import { LeaveRequestStatus } from "@/generated/prisma/client";
import { balanceDaysOf } from "@/src/modules/hr/lib/sick-case";
import { prisma } from "@/lib/prisma";
import { isCurrentContractLeaveYearPeriod } from "@/src/modules/hr/components/contract-leave-year-display";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import {
  isLeavePeriodStarted,
  splitLeaveTakenForDisplay,
} from "@/src/modules/hr/lib/leave-balance-math";
import { resolveYearScopedBalanceAmounts } from "@/src/modules/hr/lib/contract-year-leave-display";
import {
  getVacationForfeitureWarningForEmployee,
  type VacationForfeitureWarning,
} from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import {
  describeSupervisorResolutionIssue,
  getCachedEmployeeSupervisor,
  type ResolvedEmployeeSupervisor,
} from "@/src/modules/hr/data/resolve-employee-supervisor";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type SelfServiceSupervisorSummary = {
  positionTitle: string | null;
  employeeName: string | null;
  employeeNumber: string | null;
  isActing: boolean;
  issue: ResolvedEmployeeSupervisor["resolutionIssue"];
  issueMessage: string | null;
  /** This person's backup approver while their manager is away. */
  coverName?: string | null;
  /** The employee's own position, for "Change in Organization". */
  employeePositionId?: string | null;
};

export type SelfServiceLeaveBalanceSummary = {
  leaveTypeId: string;
  leaveTypeName: string;
  leaveTypeCode: string;
  /** Contract-year entitlement when year rows exist; else ledger entitlement. */
  entitlement: string;
  availableBalance: string;
  reserved: string;
  /** Approved leave that has not started yet (still in ledger `taken`). */
  approved: string;
  /** Approved leave that has started or completed. */
  taken: string;
  cycleEnd: string;
  yearScoped?: boolean;
  rolledOverFromPriorYears?: string | null;
};

export type SelfServiceVacationForfeitureWarning = VacationForfeitureWarning;

export type SelfServiceProfileExtras = {
  supervisor: SelfServiceSupervisorSummary;
  leaveBalances: SelfServiceLeaveBalanceSummary[];
  vacationForfeitureWarning: SelfServiceVacationForfeitureWarning | null;
};

export async function getSelfServiceProfileExtras(
  employeeId: string,
): Promise<SelfServiceProfileExtras> {
  await reconcileEmploymentContractsForEmployee(employeeId);

  const [
    supervisor,
    allLeaveBalances,
    approvedRequests,
    vacationForfeitureWarning,
    currentContract,
  ] = await Promise.all([
    getCachedEmployeeSupervisor(employeeId),
    prisma.employeeLeaveBalance.findMany({
      where: {
        supersededAt: null,
        employeeId,
        contract: liveEmploymentContractWhere,
        leaveType: {
          isActive: true,
        },
      },
      orderBy: [
        {
          leaveType: {
            sortOrder: "asc",
          },
        },
      ],
      select: {
        id: true,
        leaveTypeId: true,
        entitlement: true,
        availableBalance: true,
        reserved: true,
        taken: true,
        cycleStart: true,
        cycleEnd: true,
        carriedForward: true,
        leaveYearBasis: true,
        leaveType: {
          select: {
            code: true,
            name: true,
            category: true,
          },
        },
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        employeeId,
        status: LeaveRequestStatus.APPROVED,
        contract: liveEmploymentContractWhere,
      },
      select: {
        leaveBalanceId: true,
        leaveTypeId: true,
        startDate: true,
        requestedQuantity: true,
        extendedQuantity: true,
        ownBalanceQuantity: true,
      },
    }),
    getVacationForfeitureWarningForEmployee(employeeId),
    prisma.employmentContract.findFirst({
      where: {
        employeeId,
        ...liveEmploymentContractWhere,
      },
      select: {
        id: true,
        leaveYears: {
          orderBy: { yearIndex: "asc" },
          select: {
            yearIndex: true,
            periodStart: true,
            periodEnd: true,
            vacationDays: true,
            personalDays: true,
            additionalVacationDays: true,
            sickDays: true,
          },
        },
      },
    }),
  ]);

  // Leave-year and contract-year contracts have one row per year: show the
  // year that contains today (else the latest that has started).
  const leaveBalances = currentCyclePerLeaveType(allLeaveBalances);

  const yearUsage = currentContract
    ? await getEmployeeLeaveYearUsage(employeeId, currentContract.id)
    : [];

  const leaveYears = (currentContract?.leaveYears ?? []).map((year) => ({
    yearIndex: year.yearIndex,
    periodStart: year.periodStart.toISOString().slice(0, 10),
    periodEnd: year.periodEnd?.toISOString().slice(0, 10) ?? null,
    vacationDays: year.vacationDays?.toString() ?? null,
    personalDays: year.personalDays?.toString() ?? null,
    additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
    sickDays: year.sickDays?.toString() ?? null,
  }));
  const currentYear =
    leaveYears.find((year) =>
      isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
    ) ?? null;

  const approvedNotYetStartedByBalanceId = new Map<string, number>();
  const approvedNotYetStartedByLeaveTypeId = new Map<string, number>();

  for (const request of approvedRequests) {
    if (isLeavePeriodStarted(request.startDate)) {
      continue;
    }

    // Extended sick days take nothing from the balance.
    const quantity = request.ownBalanceQuantity == null ? balanceDaysOf(request) : Number(request.ownBalanceQuantity.toString());

    if (!Number.isFinite(quantity) || quantity <= 0) {
      continue;
    }

    if (request.leaveBalanceId) {
      approvedNotYetStartedByBalanceId.set(
        request.leaveBalanceId,
        (approvedNotYetStartedByBalanceId.get(request.leaveBalanceId) ?? 0) +
          quantity,
      );
      continue;
    }

    approvedNotYetStartedByLeaveTypeId.set(
      request.leaveTypeId,
      (approvedNotYetStartedByLeaveTypeId.get(request.leaveTypeId) ?? 0) +
        quantity,
    );
  }

  return {
    supervisor: { ...mapSupervisor(supervisor), coverName: supervisor?.supervisorUserId ? await loadBackupName(employeeId) : null },
    leaveBalances: leaveBalances.map((balance) => {
      const approvedNotYetStarted =
        (approvedNotYetStartedByBalanceId.get(balance.id) ?? 0) +
        (approvedNotYetStartedByLeaveTypeId.get(balance.leaveTypeId) ?? 0);
      const split = splitLeaveTakenForDisplay(
        balance.taken.toString(),
        String(approvedNotYetStarted),
      );
      // A row cut by a leave year already is this year's balance.
      const yearScoped = balance.leaveYearBasis
        ? {
            yearScoped: true,
            entitlement: balance.entitlement.toString(),
            reserved: balance.reserved.toString(),
            taken: split.taken,
            availableBalance: balance.availableBalance.toString(),
            rolledOverFromPriorYears:
              Number(balance.carriedForward.toString()) > 0
                ? balance.carriedForward.toString()
                : null,
          }
        : resolveYearScopedBalanceAmounts({
        leaveTypeCategory: balance.leaveType.category,
        leaveTypeCode: balance.leaveType.code,
        leaveYears,
        currentYearIndex: currentYear?.yearIndex ?? null,
        usage: yearUsage,
        ledger: {
          entitlement: balance.entitlement.toString(),
          reserved: balance.reserved.toString(),
          taken: split.taken,
          availableBalance: balance.availableBalance.toString(),
        },
      });

      return {
        leaveTypeId: balance.leaveTypeId,
        leaveTypeName: balance.leaveType.name,
        leaveTypeCode: balance.leaveType.code,
        entitlement: yearScoped.entitlement,
        availableBalance: yearScoped.availableBalance,
        reserved: yearScoped.reserved,
        approved:
          yearScoped.yearScoped && !balance.leaveYearBasis
            ? yearScoped.reserved
            : split.approved,
        taken: yearScoped.taken,
        cycleEnd: balance.cycleEnd.toISOString().slice(0, 10),
        yearScoped: yearScoped.yearScoped,
        rolledOverFromPriorYears: yearScoped.rolledOverFromPriorYears,
      };
    }),
    vacationForfeitureWarning,
  };
}

function currentCyclePerLeaveType<
  T extends { leaveTypeId: string; cycleStart: Date; cycleEnd: Date },
>(rows: T[], asOf: Date = new Date()): T[] {
  const today = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const byType = new Map<string, T>();
  for (const row of rows) {
    const start = row.cycleStart.getTime();
    const end = row.cycleEnd.getTime();
    const current = byType.get(row.leaveTypeId);
    const contains = start <= today && end >= today;
    if (!current) {
      byType.set(row.leaveTypeId, row);
      continue;
    }
    const currentContains =
      current.cycleStart.getTime() <= today && current.cycleEnd.getTime() >= today;
    if (currentContains) continue;
    if (contains) {
      byType.set(row.leaveTypeId, row);
    } else if (start <= today && start > current.cycleStart.getTime()) {
      byType.set(row.leaveTypeId, row);
    } else if (current.cycleStart.getTime() > today && start < current.cycleStart.getTime()) {
      byType.set(row.leaveTypeId, row);
    }
  }
  // Keep the query's order (leave type sort order).
  return rows.filter((row) => byType.get(row.leaveTypeId) === row);
}

/** This person's backup approver (while their manager is away), if set. */
async function loadBackupName(employeeId: string): Promise<string | null> {
  const row = await prisma.workflowBackupApprover.findFirst({
    where: {
      subjectEmployeeId: employeeId,
      revokedAt: null,
      OR: [{ workflowKey: null }, { workflowKey: "leave" }],
    },
    orderBy: { createdAt: "desc" },
    select: { backupUserId: true },
  });
  if (!row) return null;
  // board-allowed: the backup is checked as non-Board when it is set
  const user = await prisma.user.findFirst({
    where: { id: row.backupUserId, isActive: true },
    select: {
      firstName: true,
      lastName: true,
      employee: { select: { preferredName: true, firstName: true, lastName: true } },
    },
  });
  if (!user) return null;
  return user.employee
    ? `${user.employee.preferredName ?? user.employee.firstName} ${user.employee.lastName}`
    : `${user.firstName} ${user.lastName}`;
}

function mapSupervisor(
  supervisor: ResolvedEmployeeSupervisor | null,
): SelfServiceSupervisorSummary {
  if (!supervisor) {
    return {
      positionTitle: null,
      employeeName: null,
      employeeNumber: null,
      isActing: false,
      issue: "NO_POSITION",
      issueMessage: describeSupervisorResolutionIssue(null),
    };
  }

  const hasPerson = Boolean(supervisor.supervisorEmployeeName);

  return {
    employeePositionId: supervisor.employeePositionId,
    positionTitle: supervisor.supervisorPositionTitle || null,
    employeeName: supervisor.supervisorEmployeeName,
    employeeNumber: supervisor.supervisorEmployeeNumber,
    isActing: supervisor.isActingSupervisor,
    issue: supervisor.resolutionIssue,
    issueMessage: hasPerson
      ? null
      : describeSupervisorResolutionIssue(supervisor),
  };
}
