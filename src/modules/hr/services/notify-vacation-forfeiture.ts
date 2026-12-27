import { getKeptDaysByBalance, lessKept } from "@/src/modules/hr/data/get-kept-leave";
import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { resolveEmployeeSupervisor } from "@/src/modules/hr/data/resolve-employee-supervisor";
import { getLeaveForfeitureSettings } from "@/src/modules/hr/data/get-leave-forfeiture-settings";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import type { LeaveForfeitureSettings } from "@/src/modules/hr/lib/leave-forfeiture-settings";
import {
  buildLeaveBalancesUrl,
  buildSelfLeaveForfeitureUrl,
} from "@/src/modules/hr/lib/leave-balances-url";
import {
  evaluateVacationForfeitureAlert,
  formatVacationForfeitureMessage,
  VACATION_FORFEITURE_NOTIFICATION_TITLE,
  VACATION_LEAVE_TYPE_CODE,
} from "@/src/modules/hr/lib/vacation-forfeiture";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getCarryWindowUsage } from "@/src/modules/hr/data/get-carry-window-usage";
import { carryForwardExpiryOn } from "@/src/modules/hr/lib/leave-accrual";
import {
  leaveOpeningInWindow,
  CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE,
  evaluateCarriedOverExpiryAlert,
  formatCarriedOverExpiryMessage,
} from "@/src/modules/hr/lib/leave-rules";
import { getLeaveYouCanTake } from "@/src/modules/hr/data/get-leave-you-can-take";
import { daysLostAtContractEnd } from "@/src/modules/hr/services/contract-renewal";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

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

export type VacationForfeitureReminderResult = {
  considered: number;
  notified: number;
  skipped: number;
};

export type NotifyVacationForfeitureOptions = {
  /** When set, only evaluate this employee's current contract. */
  employeeId?: string;
  asOf?: Date;
  /** Override settings (tests). */
  settings?: LeaveForfeitureSettings;
};

async function resolveHrRecipients(
  organizationId: string,
  settings: LeaveForfeitureSettings,
): Promise<
  { id: string; email: string | null; firstName: string; lastName: string }[]
> {
  if (
    !settings.notifyLeaveManagers &&
    settings.notifyHrRoleCodes.length === 0
  ) {
    return [];
  }

  const roleOrPermissionFilters: object[] = [];

  if (settings.notifyHrRoleCodes.length > 0) {
    roleOrPermissionFilters.push({
      code: { in: settings.notifyHrRoleCodes },
    });
  }

  if (settings.notifyLeaveManagers) {
    roleOrPermissionFilters.push({
      permissions: {
        some: {
          permission: {
            code: "leave.manage",
            isActive: true,
          },
        },
      },
    });
  }

  return prisma.user.findMany({
    where: {
      organizationId,
      isActive: true,
      roles: {
        some: {
          status: "ACTIVE",
          role: {
            isActive: true,
            OR: roleOrPermissionFilters,
          },
        },
      },
    },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
    },
  });
}

type AuthorityRecipient = {
  userId: string;
  email?: string | null;
  name?: string | null;
  sendEmail?: boolean;
};

/** Reporting officer and HR, once each, never the employee themself. */
async function resolveAuthorityRecipients(input: {
  employeeId: string;
  employeeUserId: string | null;
  settings: LeaveForfeitureSettings;
  hrPersonnel: Awaited<ReturnType<typeof resolveHrRecipients>>;
}): Promise<AuthorityRecipient[]> {
  const recipients: AuthorityRecipient[] = [];
  const seen = new Set<string>();
  const add = (recipient: { userId: string; email?: string | null; name?: string | null }) => {
    if (seen.has(recipient.userId) || recipient.userId === input.employeeUserId) return;
    seen.add(recipient.userId);
    recipients.push({ ...recipient, sendEmail: input.settings.sendEmailAlerts });
  };

  if (input.settings.notifySupervisor) {
    try {
      const reportingOfficer = await resolveEmployeeSupervisor(input.employeeId);
      if (reportingOfficer?.supervisorUserId) {
        add({
          userId: reportingOfficer.supervisorUserId,
          email: reportingOfficer.supervisorUserEmail,
          name: reportingOfficer.supervisorUserName,
        });
      }
    } catch (error) {
      console.error("Leave use-or-lose: reporting officer lookup failed:", input.employeeId, error);
    }
  }

  for (const hrUser of input.hrPersonnel) {
    add({ userId: hrUser.id, email: hrUser.email, name: `${hrUser.firstName} ${hrUser.lastName}` });
  }

  return recipients;
}

/**
 * Creates in-app notifications when an active contract ends within the notice days
 * and the employee still has available VAC balance that cannot roll over.
 *
 * Recipients are controlled by DomainSetting `leave.forfeiture`
 * (employee, supervisor, HR role codes, leave.manage holders).
 *
 * Dedupes per contract using a stable title within 14 days.
 */
export async function notifyVacationForfeitureReminders(
  options: NotifyVacationForfeitureOptions = {},
): Promise<VacationForfeitureReminderResult> {
  const today = startOfUtcDay(options.asOf ?? new Date());

  const organizations = await prisma.organization.findMany({
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });

  if (organizations.length === 0) {
    return { considered: 0, notified: 0, skipped: 0 };
  }

  let considered = 0;
  let notified = 0;
  let skipped = 0;

  for (const organization of organizations) {
  const settings =
    options.settings ?? (await getLeaveForfeitureSettings(organization.id));
  const windowEnd = addUtcDays(today, settings.noticeDays);

  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      supersededAt: null,
      // Not a later leave year opened early for leave booked ahead.
      cycleStart: { lte: today },
      ...(options.employeeId ? { employeeId: options.employeeId } : {}),
      availableBalance: {
        gt: 0,
      },
      leaveType: {
        code: VACATION_LEAVE_TYPE_CODE,
        isActive: true,
      },
      contract: {
        isCurrent: true,
        status: {
          in: ["ACTIVE", "EXPIRED"],
        },
        endDate: {
          not: null,
          lte: windowEnd,
        },
        employee: {
          organizationId: organization.id,
          // Board members have no vacation leave to forfeit.
          ...staffOnlyEmployeeWhere(),
        },
      },
    },
    select: {
      id: true,
      availableBalance: true,
      leaveYearBasis: true,
      leaveType: { select: { carryForwardAllowed: true, carryIntoRenewal: true, carryForwardLimit: true } },
      employeeId: true,
      contractId: true,
      contract: {
        select: {
          id: true,
          endDate: true,
          contractNumber: true,
          jobTitle: true,
          employee: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              employeeNumber: true,
              position: {
                select: { title: true },
              },
              assignments: {
                where: { isCurrent: true },
                take: 1,
                select: {
                  position: { select: { title: true } },
                },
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
      },
    },
  });

  const hrPersonnel =
    settings.notifyLeaveManagers || settings.notifyHrRoleCodes.length > 0
      ? await resolveHrRecipients(organization.id, settings)
      : [];

  const dedupeSince = addUtcDays(today, -14);
  // Days kept on outside approval are not lost: leave them out.
  const kept = await getKeptDaysByBalance(balances.map((balance) => balance.id));

  for (const balance of balances) {
    const contract = balance.contract;
    const employee = contract.employee;
    const alert = evaluateVacationForfeitureAlert({
      availableVacation: await daysLostAtContractEnd(prisma, { contractId: contract.id, organizationId: organization.id, available: Number(lessKept(balance.availableBalance, kept.get(balance.id))), leaveYearBasis: balance.leaveYearBasis, leaveType: balance.leaveType }),
      contractEndDate: contract.endDate,
      asOf: today,
      noticeDays: settings.noticeDays,
    });

    if (!alert) {
      skipped += 1;
      continue;
    }

    const existing = await prisma.notification.findFirst({
      where: {
        relatedType: "EmploymentContract",
        relatedId: contract.id,
        title: VACATION_FORFEITURE_NOTIFICATION_TITLE,
        createdAt: {
          gte: dedupeSince,
        },
      },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    const employeeUser = employee.user;
    const authorityRecipients = await resolveAuthorityRecipients({
      employeeId: employee.id,
      employeeUserId: employeeUser?.id ?? null,
      settings,
      hrPersonnel,
    });

    const willNotifyEmployee = Boolean(
      settings.notifyEmployee && employeeUser?.isActive,
    );

    if (authorityRecipients.length === 0 && !willNotifyEmployee) {
      skipped += 1;
      continue;
    }

    const employeeName = `${employee.firstName} ${employee.lastName}`;
    const message = formatVacationForfeitureMessage(alert, {
      employeeName,
    });
    const authorityMessage = `${employee.employeeNumber} · ${
      resolveEmployeePositionTitle({
        assignmentPositionTitle: employee.assignments[0]?.position?.title,
        positionTitle: employee.position?.title,
        contractJobTitle: contract.jobTitle,
      }) ?? contract.jobTitle
    }${
      contract.contractNumber ? ` (${contract.contractNumber})` : ""
    }. ${message}`;

    const authorityBalancesUrl = buildLeaveBalancesUrl({
      employeeId: employee.id,
      focus: "forfeiture",
    });

    // Authority recipients (supervisor / HR) → People leave balances for this employee.
    if (authorityRecipients.length > 0) {
      await createSystemNotification({
        title: VACATION_FORFEITURE_NOTIFICATION_TITLE,
        message: authorityMessage,
        severity: NotificationSeverity.WARNING,
        moduleKey: "hr",
        actionUrl: authorityBalancesUrl,
        relatedType: "EmploymentContract",
        relatedId: contract.id,
        recipients: authorityRecipients,
        ...(settings.sendEmailAlerts
          ? {
              email: {
                subject: VACATION_FORFEITURE_NOTIFICATION_TITLE,
                textBody: `${authorityMessage}\n\nOpen leave balances to review entitlement, taken, and available vacation.`,
                actionLabel: "Review leave balances",
              },
            }
          : {}),
      });
    }

    // Employee self-service → My Leave (they cannot open People balances).
    if (willNotifyEmployee && employeeUser) {
      const selfMessage = formatVacationForfeitureMessage(alert);
      await createSystemNotification({
        title: VACATION_FORFEITURE_NOTIFICATION_TITLE,
        message: selfMessage,
        severity: NotificationSeverity.WARNING,
        moduleKey: "hr",
        actionUrl: buildSelfLeaveForfeitureUrl(),
        relatedType: "EmploymentContract",
        relatedId: contract.id,
        recipients: [
          {
            userId: employeeUser.id,
            email: employeeUser.email,
            name: `${employeeUser.firstName} ${employeeUser.lastName}`,
            sendEmail: settings.sendEmailAlerts,
          },
        ],
        ...(settings.sendEmailAlerts
          ? {
              email: {
                subject: VACATION_FORFEITURE_NOTIFICATION_TITLE,
                textBody: `${selfMessage}\n\nOpen My Leave to request vacation before your contract ends.`,
                actionLabel: "Open My Leave",
              },
            }
          : {}),
      });
    }

    notified += 1;
  }

  considered += balances.length;
  }

  return {
    considered,
    notified,
    skipped,
  };
}

/**
 * Carried-over (rolled-over) leave that will be lost at its take-by date
 * (leave type "Carried leave must be used within"): tells the employee, the
 * reporting officer and HR that it must be taken or it will be lost.
 * Same recipients and notice days as the contract-end alert; repeats every
 * 14 days per balance while days are still at risk.
 */
export async function notifyCarriedOverLeaveExpiryReminders(
  options: NotifyVacationForfeitureOptions = {},
): Promise<VacationForfeitureReminderResult> {
  const today = startOfUtcDay(options.asOf ?? new Date());
  const organizations = await prisma.organization.findMany({ select: { id: true }, orderBy: { createdAt: "asc" } });

  let considered = 0;
  let notified = 0;
  let skipped = 0;

  for (const organization of organizations) {
    const settings = options.settings ?? (await getLeaveForfeitureSettings(organization.id));
    if (!settings.warnCarriedOver) continue;

    const balances = await prisma.employeeLeaveBalance.findMany({
      where: {
        supersededAt: null,
        carriedForward: { gt: 0 },
        availableBalance: { gt: 0 },
        cycleStart: { lte: today },
        cycleEnd: { gte: today },
        ...(options.employeeId ? { employeeId: options.employeeId } : {}),
        leaveType: { isActive: true, carryForwardAllowed: true, carryForwardExpiryDays: { not: null } },
        employee: { organizationId: organization.id, isArchived: false, ...staffOnlyEmployeeWhere() },
      },
      select: {
        id: true,
        cycleStart: true,
        carriedForward: true,
        availableBalance: true,
        taken: true,
        reserved: true,
        leaveType: { select: { name: true, carryForwardExpiryDays: true } },
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeNumber: true,
            user: { select: { id: true, email: true, firstName: true, lastName: true, isActive: true } },
          },
        },
      },
    });
    considered += balances.length;
    if (balances.length === 0) continue;

    const hrPersonnel =
      settings.notifyLeaveManagers || settings.notifyHrRoleCodes.length > 0
        ? await resolveHrRecipients(organization.id, settings)
        : [];
    const dedupeSince = addUtcDays(today, -14);
    const kept = await getKeptDaysByBalance(balances.map((balance) => balance.id));
    const used = await getCarryWindowUsage(
      balances.map((balance) => ({
        id: balance.id,
        taken: balance.taken,
        reserved: balance.reserved,
        expiresOn: carryForwardExpiryOn(balance.cycleStart, balance.leaveType.carryForwardExpiryDays ?? 0),
      })),
    );

    for (const balance of balances) {
      const expiryDays = balance.leaveType.carryForwardExpiryDays;
      const alert = evaluateCarriedOverExpiryAlert({
        carriedForward: balance.carriedForward.toString(),
        availableBalance: lessKept(balance.availableBalance, kept.get(balance.id)),
        used: used.get(balance.id) ?? 0,
        expiresOn: expiryDays ? carryForwardExpiryOn(balance.cycleStart, expiryDays) : null,
        asOf: today,
        noticeDays: settings.noticeDays,
      });
      if (!alert) {
        skipped += 1;
        continue;
      }

      const existing = await prisma.notification.findFirst({
        where: {
          relatedType: "EmployeeLeaveBalance",
          relatedId: balance.id,
          title: CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE,
          createdAt: { gte: dedupeSince },
        },
        select: { id: true },
      });
      if (existing) {
        skipped += 1;
        continue;
      }

      const employee = balance.employee;
      const employeeUser = employee.user;
      const authorityRecipients = await resolveAuthorityRecipients({
        employeeId: employee.id,
        employeeUserId: employeeUser?.id ?? null,
        settings,
        hrPersonnel,
      });
      const willNotifyEmployee = Boolean(settings.notifyEmployee && employeeUser?.isActive);
      if (authorityRecipients.length === 0 && !willNotifyEmployee) {
        skipped += 1;
        continue;
      }

      const leaveTypeName = balance.leaveType.name;
      const severity = alert.isUrgent ? NotificationSeverity.CRITICAL : NotificationSeverity.WARNING;

      if (authorityRecipients.length > 0) {
        const message = `${employee.employeeNumber}. ${formatCarriedOverExpiryMessage(alert, {
          leaveTypeName,
          employeeName: `${employee.firstName} ${employee.lastName}`,
        })}`;
        await createSystemNotification({
          title: CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE,
          message,
          severity,
          moduleKey: "hr",
          actionUrl: buildLeaveBalancesUrl({ employeeId: employee.id, focus: "forfeiture" }),
          relatedType: "EmployeeLeaveBalance",
          relatedId: balance.id,
          recipients: authorityRecipients,
          ...(settings.sendEmailAlerts
            ? {
                email: {
                  subject: CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE,
                  textBody: `${message}\n\nOpen leave balances to plan the leave with them.`,
                  actionLabel: "Review leave balances",
                },
              }
            : {}),
        });
      }

      if (willNotifyEmployee && employeeUser) {
        const message = formatCarriedOverExpiryMessage(alert, { leaveTypeName });
        await createSystemNotification({
          title: CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE,
          message,
          severity,
          moduleKey: "hr",
          actionUrl: buildSelfLeaveForfeitureUrl(),
          relatedType: "EmployeeLeaveBalance",
          relatedId: balance.id,
          recipients: [
            {
              userId: employeeUser.id,
              email: employeeUser.email,
              name: `${employeeUser.firstName} ${employeeUser.lastName}`,
              sendEmail: settings.sendEmailAlerts,
            },
          ],
          ...(settings.sendEmailAlerts
            ? {
                email: {
                  subject: CARRIED_OVER_EXPIRY_NOTIFICATION_TITLE,
                  textBody: `${message}\n\nOpen My Leave to request it.`,
                  actionLabel: "Open My Leave",
                },
              }
            : {}),
        });
      }

      notified += 1;
    }
  }

  return { considered, notified, skipped };
}

/**
 * The day a waiting period ends (leave type "Can be taken after … months"),
 * tells the employee and their reporting officer once that the leave can
 * now be applied for, with the days available. Catches up for 7 days in
 * case the job did not run on the day.
 */
export async function notifyLeaveNowOpenReminders(
  options: { asOf?: Date; employeeId?: string } = {},
): Promise<VacationForfeitureReminderResult> {
  const today = startOfUtcDay(options.asOf ?? new Date());
  const earliest = addUtcDays(today, -7);
  let considered = 0;
  let notified = 0;
  let skipped = 0;

  const leaveTypes = await prisma.leaveType.findMany({
    where: { isActive: true, requiresBalance: true, waitBeforeUseMonths: { gt: 0 } },
    select: { id: true, organizationId: true, name: true, waitBeforeUseMonths: true, waitCountsEachYear: true },
  });
  if (leaveTypes.length === 0) return { considered, notified, skipped };

  for (const leaveType of leaveTypes) {
    const months = leaveType.waitBeforeUseMonths!;
    // Contracts whose start + months falls in [earliest, today] started
    // between (earliest − months − 1 month) and today − months: filter in code.
    const startedAfter = addUtcDays(earliest, -(months + 1) * 31);
    const contracts = await prisma.employmentContract.findMany({
      where: {
        ...liveEmploymentContractWhere,
        ...(options.employeeId ? { employeeId: options.employeeId } : {}),
        // Each-year wait: any contract can have a year opening now.
        startDate: leaveType.waitCountsEachYear ? { lte: today } : { gte: startedAfter, lte: today },
        employee: { organizationId: leaveType.organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
        leaveBalances: { some: { leaveTypeId: leaveType.id, supersededAt: null } },
      },
      select: {
        id: true,
        startDate: true,
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            user: { select: { id: true, email: true, firstName: true, lastName: true, isActive: true } },
          },
        },
      },
    });

    for (const contract of contracts) {
      const opening = leaveOpeningInWindow({
        contractStart: contract.startDate,
        waitBeforeUseMonths: months,
        eachYear: leaveType.waitCountsEachYear,
        from: earliest,
        to: today,
      });
      if (!opening) continue;
      considered += 1;

      // Year 1 keeps the plain title (sent once per contract, as before).
      const title =
        opening.yearIndex > 1
          ? `${leaveType.name} for contract year ${opening.yearIndex} can now be applied for`
          : `${leaveType.name} can now be applied for`;
      const existing = await prisma.notification.findFirst({
        where: { relatedType: "EmploymentContract", relatedId: contract.id, title },
        select: { id: true },
      });
      const waived = await prisma.leaveOverride.findFirst({
        where: { contractId: contract.id, leaveTypeId: leaveType.id, kind: "WAIVE_WAITING_PERIOD" },
        select: { id: true },
      });
      if (existing || waived) {
        skipped += 1;
        continue;
      }

      const canTake = await getLeaveYouCanTake(contract.employee.id, today);
      const item = canTake?.items.find((entry) => entry.leaveTypeId === leaveType.id);
      const daysText = item && item.canApplyFor > 0 ? ` ${item.canApplyFor} day(s) can be applied for now.` : "";
      const employee = contract.employee;
      const employeeUser = employee.user?.isActive ? employee.user : null;

      if (employeeUser) {
        await createSystemNotification({
          title,
          message: `Your waiting period has ended: you can now apply for ${leaveType.name.toLowerCase()}.${daysText}`,
          severity: NotificationSeverity.SUCCESS,
          moduleKey: "hr",
          actionUrl: "/me/leave",
          relatedType: "EmploymentContract",
          relatedId: contract.id,
          recipients: [
            {
              userId: employeeUser.id,
              email: employeeUser.email,
              name: `${employeeUser.firstName} ${employeeUser.lastName}`,
            },
          ],
        });
      }

      try {
        const officer = await resolveEmployeeSupervisor(employee.id);
        if (officer?.supervisorUserId && officer.supervisorUserId !== employeeUser?.id) {
          await createSystemNotification({
            title,
            message: `${employee.firstName} ${employee.lastName} can now apply for ${leaveType.name.toLowerCase()}.${daysText}`,
            severity: NotificationSeverity.INFORMATION,
            moduleKey: "hr",
            actionUrl: `/people/employees/${employee.id}`,
            relatedType: "EmploymentContract",
            relatedId: contract.id,
            recipients: [
              {
                userId: officer.supervisorUserId,
                email: officer.supervisorUserEmail,
                name: officer.supervisorUserName,
              },
            ],
          });
        }
      } catch (error) {
        console.error("Leave now open: reporting officer lookup failed:", employee.id, error);
      }

      notified += 1;
    }
  }

  return { considered, notified, skipped };
}
