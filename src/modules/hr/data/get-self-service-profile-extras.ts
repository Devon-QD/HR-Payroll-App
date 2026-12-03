import { LeaveRequestStatus } from "@/generated/prisma/client";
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
  resolveEmployeeSupervisor,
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
  /** Who approves while the manager is away (set on the Organization page). */
  coverName?: string | null;
  /** The employee's own position, for "Change in Organization". */
  employeePositionId?: string | null;
};

export type SelfServiceLeaveBalanceSummary = {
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
    leaveBalances,
    approvedRequests,
    vacationForfeitureWarning,
    currentContract,
  ] = await Promise.all([
    resolveEmployeeSupervisor(employeeId),
    prisma.employeeLeaveBalance.findMany({
      where: {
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
        cycleEnd: true,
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

    const quantity = Number(request.requestedQuantity.toString());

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
    supervisor: { ...mapSupervisor(supervisor), coverName: await loadCoverName(supervisor) },
    leaveBalances: leaveBalances.map((balance) => {
      const approvedNotYetStarted =
        (approvedNotYetStartedByBalanceId.get(balance.id) ?? 0) +
        (approvedNotYetStartedByLeaveTypeId.get(balance.leaveTypeId) ?? 0);
      const split = splitLeaveTakenForDisplay(
        balance.taken.toString(),
        String(approvedNotYetStarted),
      );
      const yearScoped = resolveYearScopedBalanceAmounts({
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
        leaveTypeName: balance.leaveType.name,
        leaveTypeCode: balance.leaveType.code,
        entitlement: yearScoped.entitlement,
        availableBalance: yearScoped.availableBalance,
        reserved: yearScoped.reserved,
        approved: yearScoped.yearScoped ? yearScoped.reserved : split.approved,
        taken: yearScoped.taken,
        cycleEnd: balance.cycleEnd.toISOString().slice(0, 10),
        yearScoped: yearScoped.yearScoped,
        rolledOverFromPriorYears: yearScoped.rolledOverFromPriorYears,
      };
    }),
    vacationForfeitureWarning,
  };
}

/** The manager's standing cover (ALTERNATE), if one is set. */
async function loadCoverName(
  supervisor: ResolvedEmployeeSupervisor | null,
): Promise<string | null> {
  if (!supervisor?.supervisorUserId) return null;
  const row = await prisma.workflowDelegation.findFirst({
    where: {
      fromUserId: supervisor.supervisorUserId,
      kind: "ALTERNATE",
      revokedAt: null,
      startsOn: { lte: new Date() },
      OR: [{ workflowKey: null }, { workflowKey: "leave" }],
      AND: [{ OR: [{ endsOn: null }, { endsOn: { gte: new Date() } }] }],
    },
    orderBy: { createdAt: "desc" },
    select: { toUserId: true },
  });
  if (!row) return null;
  // board-allowed: the cover is checked as non-Board when it is set
  const user = await prisma.user.findFirst({
    where: { id: row.toUserId, isActive: true },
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
