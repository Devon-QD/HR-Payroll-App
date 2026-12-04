import { prisma } from "@/lib/prisma";
import {
  getWorkflowEngineSettings,
  resolveLeaveEngineRoute,
} from "@/src/modules/workflow/services/leave-workflow-engine";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import {
  describeSupervisorResolutionIssue,
  resolveEmployeeSupervisor,
} from "@/src/modules/hr/data/resolve-employee-supervisor";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import { isCurrentContractLeaveYearPeriod } from "@/src/modules/hr/components/contract-leave-year-display";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import {
  computeContractYearLeaveDisplay,
  resolveYearScopedBalanceAmounts,
} from "@/src/modules/hr/lib/contract-year-leave-display";
import type { LeaveRequestMode } from "@/src/modules/hr/lib/leave-request-mode";
import { createContractLeaveBalances } from "@/src/modules/hr/services/create-contract-leave-balances";
import { ensureRollingLeaveCyclesForContract } from "@/src/modules/hr/services/rolling-leave-cycles";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type GetNewLeaveRequestDataOptions = {
  /** Employee the leave request is for. */
  employeeId: string;
  /** Actor creating the request (for balance generation audit). */
  actingUserId: string;
  /** Must match the employee's organization. */
  organizationId: string;
  mode: LeaveRequestMode;
};

export async function getNewLeaveRequestData(
  options: GetNewLeaveRequestDataOptions,
) {
  await reconcileEmploymentContractsForEmployee(options.employeeId);

  const employee = await prisma.employee.findFirst({
    where: {
      id: options.employeeId,
      organizationId: options.organizationId,
      isArchived: false,
      // Board members have no leave.
      ...staffOnlyEmployeeWhere(),
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      organizationId: true,
      position: { select: { title: true } },
      assignments: {
        where: { isCurrent: true },
        take: 1,
        select: {
          position: { select: { title: true } },
        },
      },
    },
  });

  if (!employee) {
    return null;
  }

  async function loadBalances() {
    return prisma.employeeLeaveBalance.findMany({
      where: {
        supersededAt: null,
        employeeId: employee!.id,
        contract: liveEmploymentContractWhere,
        leaveType: {
          isActive: true,
        },
      },
      orderBy: [
        {
          cycleStart: "desc",
        },
        {
          leaveType: {
            sortOrder: "asc",
          },
        },
      ],
      select: {
        id: true,
        contractId: true,
        leaveTypeId: true,
        cycleStart: true,
        cycleEnd: true,
        entitlement: true,
        reserved: true,
        taken: true,
        availableBalance: true,
        contract: {
          select: {
            contractNumber: true,
            jobTitle: true,
            endDate: true,
          },
        },
        leaveType: {
          select: {
            code: true,
            name: true,
            category: true,
            requiresDocument: true,
            documentRequiredAfter: true,
            minimumNoticeDays: true,
            maximumConsecutiveDays: true,
            requiresBalance: true,
            allowsNegativeBalance: true,
          },
        },
      },
    });
  }

  const liveContract = await prisma.employmentContract.findFirst({
    where: {
      employeeId: employee.id,
      ...liveEmploymentContractWhere,
    },
    select: {
      id: true,
    },
  });

  // A new leave year may have started since the scheduled job last ran.
  if (liveContract) {
    try {
      await ensureRollingLeaveCyclesForContract(liveContract.id, {
        createdByUserId: options.actingUserId,
      });
    } catch (error) {
      console.error("Unable to open the current leave year:", error);
    }
  }

  let balances = await loadBalances();

  if (balances.length === 0 && liveContract) {
    try {
      await createContractLeaveBalances(
        liveContract.id,
        options.actingUserId,
      );
      balances = await loadBalances();
    } catch (error) {
      console.error(
        "Unable to generate leave balances for current contract:",
        error,
      );
    }
  }

  // Heal: personalDays on leave years but no PERSONAL balance (type was missing).
  const hasPersonalBalance = balances.some(
    (balance) =>
      balance.leaveType.category === "PERSONAL" ||
      balance.leaveType.code.toUpperCase() === "PERSONAL" ||
      balance.leaveType.code.toUpperCase() === "PERS",
  );
  if (!hasPersonalBalance && liveContract) {
    const personalYear = await prisma.employmentContractLeaveYear.findFirst({
      where: {
        contractId: liveContract.id,
        personalDays: { not: null },
      },
      select: { id: true },
    });
    if (personalYear) {
      try {
        await createContractLeaveBalances(
          liveContract.id,
          options.actingUserId,
        );
        balances = await loadBalances();
      } catch (error) {
        console.error(
          "Unable to generate personal leave balance for current contract:",
          error,
        );
      }
    }
  }

  const [currentContract, supervisor, holidays] = await Promise.all([
    prisma.employmentContract.findFirst({
      where: {
        employeeId: employee.id,
        ...liveEmploymentContractWhere,
      },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        contractNumber: true,
        jobTitle: true,
      },
    }),
    resolveEmployeeSupervisor(employee.id),
    prisma.organizationHoliday.findMany({
      where: {
        organizationId: employee.organizationId,
        isActive: true,
      },
      select: {
        holidayDate: true,
        isRecurring: true,
      },
    }),
  ]);

  const positionTitle = resolveEmployeePositionTitle({
    assignmentPositionTitle: employee.assignments[0]?.position?.title,
    positionTitle: employee.position?.title,
    contractJobTitle: currentContract?.jobTitle,
  });

  const holidayDates = [
    ...new Set(
      holidays.map((holiday) => holiday.holidayDate.toISOString().slice(0, 10)),
    ),
  ];

  // Expand recurring holidays for the next 18 months for client preview.
  const previewStart = new Date();
  const previewEnd = new Date(previewStart);
  previewEnd.setUTCMonth(previewEnd.getUTCMonth() + 18);
  const recurringDates = new Set(holidayDates);

  for (const holiday of holidays.filter((item) => item.isRecurring)) {
    const month = holiday.holidayDate.getUTCMonth();
    const day = holiday.holidayDate.getUTCDate();
    const cursor = new Date(
      Date.UTC(previewStart.getUTCFullYear(), previewStart.getUTCMonth(), 1),
    );

    while (cursor <= previewEnd) {
      const year = cursor.getUTCFullYear();
      const candidate = new Date(Date.UTC(year, month, day));
      if (
        candidate.getUTCMonth() === month &&
        candidate >= previewStart &&
        candidate <= previewEnd
      ) {
        recurringDates.add(candidate.toISOString().slice(0, 10));
      }
      cursor.setUTCFullYear(cursor.getUTCFullYear() + 1);
    }
  }

  const seenLeaveTypeIds = new Set<string>();
  const dedupedBalances = balances.filter((balance) => {
    if (seenLeaveTypeIds.has(balance.leaveTypeId)) {
      return false;
    }
    seenLeaveTypeIds.add(balance.leaveTypeId);
    return true;
  });

  const contractIdForYears = currentContract?.id ?? dedupedBalances[0]?.contractId;

  const [leaveYears, vacationBalanceRow] = await Promise.all([
    contractIdForYears
      ? prisma.employmentContractLeaveYear.findMany({
          where: { contractId: contractIdForYears },
          orderBy: { yearIndex: "asc" },
          select: {
            yearIndex: true,
            periodStart: true,
            periodEnd: true,
            personalDays: true,
            vacationDays: true,
            additionalVacationDays: true,
            sickDays: true,
          },
        })
      : Promise.resolve([]),
    currentContract && employee.organizationId
      ? (async () => {
          const vacationType = await prisma.leaveType.findFirst({
            where: {
              organizationId: employee.organizationId,
              isActive: true,
              category: "VACATION",
            },
            select: { id: true, code: true, name: true },
          });
          if (!vacationType) {
            return null;
          }
          const vacBalance =
            (await prisma.employeeLeaveBalance.findFirst({
            where: {
              supersededAt: null,
              employeeId: employee.id,
              contractId: currentContract.id,
              leaveTypeId: vacationType.id,
              // This leave or contract year (not a later one opened early).
              cycleStart: { lte: new Date() },
            },
            orderBy: { cycleStart: "desc" },
            select: {
              id: true,
              availableBalance: true,
              leaveTypeId: true,
            },
          })) ??
            // A contract that has not started yet: its first year.
            (await prisma.employeeLeaveBalance.findFirst({
              where: {
                supersededAt: null,
                employeeId: employee.id,
                contractId: currentContract.id,
                leaveTypeId: vacationType.id,
              },
              orderBy: { cycleStart: "asc" },
              select: {
                id: true,
                availableBalance: true,
                leaveTypeId: true,
              },
            }));
          if (!vacBalance) {
            return null;
          }
          return {
            balanceId: vacBalance.id,
            leaveTypeId: vacBalance.leaveTypeId,
            leaveTypeCode: vacationType.code,
            leaveTypeName: vacationType.name,
            availableBalance: vacBalance.availableBalance.toString(),
          };
        })()
      : Promise.resolve(null),
  ]);

  const mappedLeaveYears = leaveYears.map((year) => ({
    yearIndex: year.yearIndex,
    periodStart: year.periodStart.toISOString().slice(0, 10),
    periodEnd: year.periodEnd?.toISOString().slice(0, 10) ?? null,
    personalDays: year.personalDays?.toString() ?? null,
    vacationDays: year.vacationDays?.toString() ?? null,
    additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
    sickDays: year.sickDays?.toString() ?? null,
  }));

  const currentYear =
    mappedLeaveYears.find((year) =>
      isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
    ) ?? null;

  const yearUsage =
    currentContract != null
      ? await getEmployeeLeaveYearUsage(employee.id, currentContract.id)
      : [];

  const vacationYearDisplay =
    currentYear != null
      ? computeContractYearLeaveDisplay({
          leaveTypeCategory: "VACATION",
          leaveTypeCode: "VAC",
          leaveYears: mappedLeaveYears,
          currentYearIndex: currentYear.yearIndex,
          usage: yearUsage,
        })
      : null;

  const vacationYearAvailable =
    vacationYearDisplay != null &&
    !vacationYearDisplay.usedWholeContractBalanceFallback &&
    vacationYearDisplay.remainingInYear != null
      ? String(vacationYearDisplay.remainingInYear)
      : null;

  // Engine-authoritative organisations: the engine's fallbacks (department
  // head, then HR) can route even when no supervisor resolves.
  const engineCanRoute =
    !supervisor?.supervisorUserId &&
    (await getWorkflowEngineSettings(employee.organizationId)).leaveMode ===
      "AUTHORITATIVE"
      ? (
          await resolveLeaveEngineRoute({
            organizationId: employee.organizationId,
            employeeId: employee.id,
            category: "VACATION",
          })
        ).route.ok
      : false;

  return {
    mode: options.mode,
    employee: {
      id: employee.id,
      employeeNumber: employee.employeeNumber,
      employeeName: `${employee.firstName} ${employee.lastName}`,
    },
    currentContract: currentContract
      ? {
          id: currentContract.id,
          contractNumber: currentContract.contractNumber,
          positionTitle: positionTitle ?? currentContract.jobTitle,
          hasEndDate: Boolean(currentContract.endDate),
        }
      : null,
    supervisor: supervisor
      ? {
          canApprove: Boolean(supervisor.supervisorUserId) || engineCanRoute,
          positionTitle: supervisor.supervisorPositionTitle,
          employeeName: supervisor.supervisorEmployeeName,
          employeeNumber: supervisor.supervisorEmployeeNumber,
          issue: supervisor.resolutionIssue,
          issueMessage: describeSupervisorResolutionIssue(supervisor),
        }
      : {
          canApprove: engineCanRoute,
          positionTitle: null,
          employeeName: null,
          employeeNumber: null,
          issue: "NO_POSITION" as const,
          issueMessage: describeSupervisorResolutionIssue(null),
        },
    holidayDates: [...recurringDates],
    leaveYears: mappedLeaveYears.map((year) => ({
      ...year,
      periodStart: `${year.periodStart}T00:00:00.000Z`,
      periodEnd: year.periodEnd
        ? `${year.periodEnd}T00:00:00.000Z`
        : null,
    })),
    vacationBalance: vacationBalanceRow
      ? {
          ...vacationBalanceRow,
          availableBalance:
            vacationYearAvailable ?? vacationBalanceRow.availableBalance,
        }
      : null,
    balances: dedupedBalances.map((balance) => {
      const yearScoped = resolveYearScopedBalanceAmounts({
        leaveTypeCategory: balance.leaveType.category,
        leaveTypeCode: balance.leaveType.code,
        leaveYears: mappedLeaveYears,
        currentYearIndex: currentYear?.yearIndex ?? null,
        usage: yearUsage,
        ledger: {
          entitlement: balance.entitlement.toString(),
          reserved: balance.reserved.toString(),
          taken: balance.taken.toString(),
          availableBalance: balance.availableBalance.toString(),
        },
      });

      return {
        id: balance.id,
        contractId: balance.contractId,
        leaveTypeId: balance.leaveTypeId,
        contractNumber: balance.contract.contractNumber,
        positionTitle: positionTitle ?? balance.contract.jobTitle,
        cycleStart: balance.cycleStart.toISOString(),
        cycleEnd: balance.cycleEnd.toISOString(),
        leaveTypeCode: balance.leaveType.code,
        leaveTypeName: balance.leaveType.name,
        leaveTypeCategory: balance.leaveType.category,
        requiresDocument: balance.leaveType.requiresDocument,
        documentRequiredAfter:
          balance.leaveType.documentRequiredAfter?.toString() ?? null,
        minimumNoticeDays: balance.leaveType.minimumNoticeDays,
        maximumConsecutiveDays:
          balance.leaveType.maximumConsecutiveDays?.toString() ?? null,
        requiresBalance: balance.leaveType.requiresBalance,
        allowsNegativeBalance: balance.leaveType.allowsNegativeBalance,
        entitlement: yearScoped.entitlement,
        reserved: yearScoped.reserved,
        taken: yearScoped.taken,
        availableBalance: yearScoped.availableBalance,
        yearScoped: yearScoped.yearScoped,
        yearIndex: yearScoped.yearIndex,
        rolledOverFromPriorYears: yearScoped.rolledOverFromPriorYears,
      };
    }),
  };
}

/** Convenience loader for the authenticated employee's own leave form. */
export async function getSelfNewLeaveRequestData() {
  const user = await requireCurrentUser();

  if (!user.employeeId || !user.organizationId) {
    return null;
  }

  return getNewLeaveRequestData({
    employeeId: user.employeeId,
    actingUserId: user.id,
    organizationId: user.organizationId,
    mode: "self",
  });
}

export type NewLeaveRequestData = NonNullable<
  Awaited<ReturnType<typeof getNewLeaveRequestData>>
>;
