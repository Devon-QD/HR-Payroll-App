import { LeaveRequestStatus, Prisma } from "@/generated/prisma/client";
import { balanceDaysOf } from "@/src/modules/hr/lib/sick-case";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isCurrentContractLeaveYearPeriod } from "@/src/modules/hr/components/contract-leave-year-display";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import {
  isLeavePeriodStarted,
  splitLeaveTakenForDisplay,
} from "@/src/modules/hr/lib/leave-balance-math";
import { splitContractIntoLeaveYears } from "@/src/modules/hr/lib/contract-leave-years";
import {
  resolveYearScopedBalanceAmounts,
  type ContractYearEntitlementRow,
  type ContractYearLeaveUsageEvent,
} from "@/src/modules/hr/lib/contract-year-leave-display";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { contractYearIndex } from "@/src/modules/hr/lib/leave-year";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT = 25;

export type ContractLeaveBalanceRecord = {
  id: string;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  contractId: string;
  contractNumber: string | null;
  /** Always true here — query is scoped to the current employment contract. */
  contractIsCurrent: boolean;
  cycleStart: string;
  cycleEnd: string;
  /**
   * Today falls within this balance’s cycle window
   * (inclusive of cycle start/end calendar days).
   */
  isCurrentCycle: boolean;
  /** The cycle starts after today (a later year opened for leave booked ahead). */
  isLaterCycle: boolean;
  /** "Contract year 2" / "Leave year 2027-01-01 to 2027-12-31"; null for a whole-contract balance. */
  leaveYearLabel: string | null;
  leaveTypeId: string;
  leaveTypeCode: string;
  leaveTypeName: string;
  leaveTypeCategory: string;
  carryForwardAllowed: boolean;
  entitlement: string;
  accrued: string;
  carriedForward: string;
  adjustments: string;
  reserved: string;
  /** Approved leave that has not started yet (still in ledger `taken`). */
  approved: string;
  /** Approved leave that has started or completed. */
  taken: string;
  expired: string;
  openingBalance: string;
  availableBalance: string;
};

export type LeaveBalanceEmployeeMatch = {
  id: string;
  employeeNumber: string;
  name: string;
  workEmail: string | null;
  departmentName: string | null;
  /** Current-contract leave snapshot for search results / deep links. */
  leaveSummary: {
    vacationAvailable: string;
    sickAvailable: string;
    totalAvailable: string;
    totalTaken: string;
    totalApproved: string;
    leaveTypeCount: number;
  } | null;
};

export type GetContractLeaveBalancesOptions = {
  employeeId: string;
};

function employeeTokenWhere(token: string, includePersonalEmail: boolean): Prisma.EmployeeWhereInput {
  return {
    OR: [
      { employeeNumber: { contains: token, mode: "insensitive" } },
      { firstName: { contains: token, mode: "insensitive" } },
      { middleName: { contains: token, mode: "insensitive" } },
      { lastName: { contains: token, mode: "insensitive" } },
      { preferredName: { contains: token, mode: "insensitive" } },
      { workEmail: { contains: token, mode: "insensitive" } },
      // Personal email is in the personal tier: HR only.
      ...(includePersonalEmail ? [{ personalEmail: { contains: token, mode: "insensitive" as const } }] : []),
    ],
  };
}

function employeeSearchWhere(
  organizationId: string,
  query: string,
  includePersonalEmail: boolean,
): Prisma.EmployeeWhereInput {
  const tokens = query
    .trim()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return {
      organizationId,
      isArchived: false,
    };
  }

  // Every token must match some identity field so "Jane Doe" finds Jane Doe.
  return {
    organizationId,
    isArchived: false,
    AND: tokens.map((token) => employeeTokenWhere(token, includePersonalEmail)),
  };
}

function mapEmployeeMatch(employee: {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  preferredName: string | null;
  workEmail: string | null;
  department: { name: string } | null;
}): LeaveBalanceEmployeeMatch {
  return {
    id: employee.id,
    employeeNumber: employee.employeeNumber,
    name: `${employee.preferredName ?? employee.firstName} ${employee.lastName}`.trim(),
    workEmail: employee.workEmail,
    departmentName: employee.department?.name ?? null,
    leaveSummary: null,
  };
}

function emptyLeaveSummary(): LeaveBalanceEmployeeMatch["leaveSummary"] {
  return {
    vacationAvailable: "0",
    sickAvailable: "0",
    totalAvailable: "0",
    totalTaken: "0",
    totalApproved: "0",
    leaveTypeCount: 0,
  };
}

async function attachLeaveSummaries(
  matches: LeaveBalanceEmployeeMatch[],
): Promise<LeaveBalanceEmployeeMatch[]> {
  if (matches.length === 0) {
    return matches;
  }

  const employeeIds = matches.map((match) => match.id);
  const [balances, contracts] = await Promise.all([
    prisma.employeeLeaveBalance.findMany({
      where: {
        supersededAt: null,
        employeeId: { in: employeeIds },
        contract: liveEmploymentContractWhere,
      },
      select: {
        employeeId: true,
        contractId: true,
        entitlement: true,
        availableBalance: true,
        taken: true,
        reserved: true,
        leaveType: { select: { code: true, category: true } },
      },
    }),
    prisma.employmentContract.findMany({
      where: {
        employeeId: { in: employeeIds },
        ...liveEmploymentContractWhere,
      },
      select: {
        id: true,
        employeeId: true,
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

  const contractByEmployee = new Map(
    contracts.map((contract) => [contract.employeeId, contract]),
  );

  const usageByContractId = new Map<string, ContractYearLeaveUsageEvent[]>();
  await Promise.all(
    contracts.map(async (contract) => {
      const usage = await getEmployeeLeaveYearUsage(
        contract.employeeId,
        contract.id,
      );
      usageByContractId.set(contract.id, usage);
    }),
  );

  const summaryByEmployee = new Map<
    string,
    NonNullable<LeaveBalanceEmployeeMatch["leaveSummary"]>
  >();

  for (const employeeId of employeeIds) {
    summaryByEmployee.set(employeeId, emptyLeaveSummary()!);
  }

  for (const balance of balances) {
    const summary = summaryByEmployee.get(balance.employeeId);
    if (!summary) continue;

    const contract = contractByEmployee.get(balance.employeeId);
    const leaveYears: ContractYearEntitlementRow[] = (
      contract?.leaveYears ?? []
    ).map((year) => ({
      yearIndex: year.yearIndex,
      periodStart: year.periodStart.toISOString().slice(0, 10),
      periodEnd: year.periodEnd?.toISOString().slice(0, 10) ?? null,
      vacationDays: year.vacationDays?.toString() ?? null,
      personalDays: year.personalDays?.toString() ?? null,
      additionalVacationDays:
        year.additionalVacationDays?.toString() ?? null,
      sickDays: year.sickDays?.toString() ?? null,
    }));
    const currentYear =
      leaveYears.find((year) =>
        isCurrentContractLeaveYearPeriod(year.periodStart, year.periodEnd),
      ) ?? null;
    const yearScoped = resolveYearScopedBalanceAmounts({
      leaveTypeCategory: balance.leaveType.category,
      leaveTypeCode: balance.leaveType.code,
      leaveYears,
      currentYearIndex: currentYear?.yearIndex ?? null,
      usage: contract ? (usageByContractId.get(contract.id) ?? []) : [],
      ledger: {
        entitlement: balance.entitlement.toString(),
        reserved: balance.reserved.toString(),
        taken: balance.taken.toString(),
        availableBalance: balance.availableBalance.toString(),
      },
    });

    const available = Number(yearScoped.availableBalance);
    const taken = Number(yearScoped.taken);
    const reserved = Number(yearScoped.reserved);
    summary.leaveTypeCount += 1;
    summary.totalAvailable = String(Number(summary.totalAvailable) + available);
    summary.totalTaken = String(Number(summary.totalTaken) + taken);
    summary.totalApproved = String(Number(summary.totalApproved) + reserved);

    if (balance.leaveType.code === "VAC") {
      summary.vacationAvailable = String(
        Number(summary.vacationAvailable) + available,
      );
    }
    if (balance.leaveType.code === "SICK") {
      summary.sickAvailable = String(Number(summary.sickAvailable) + available);
    }
  }

  for (const summary of summaryByEmployee.values()) {
    for (const key of [
      "vacationAvailable",
      "sickAvailable",
      "totalAvailable",
      "totalTaken",
      "totalApproved",
    ] as const) {
      const value = Number(summary[key]);
      summary[key] = Number.isFinite(value) ? String(value) : "0";
    }
  }

  return matches.map((match) => ({
    ...match,
    leaveSummary: summaryByEmployee.get(match.id) ?? emptyLeaveSummary(),
  }));
}

export async function searchEmployeesForLeaveBalances(
  query: string,
  options: { listAllWhenEmpty?: boolean } = {},
): Promise<LeaveBalanceEmployeeMatch[]> {
  const trimmed = query.trim();

  if (!trimmed && !options.listAllWhenEmpty) {
    return [];
  }

  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return [];
  }

  const employees = await prisma.employee.findMany({
    // Board members are payroll-only: not listed on the leave balances screen.
    where: {
      ...employeeSearchWhere(
        organization.id,
        trimmed,
        Boolean((await getUserCapabilities())?.can("people.manage")),
      ),
      ...staffOnlyEmployeeWhere(),
    },
    orderBy: [
      {
        lastName: "asc",
      },
      {
        firstName: "asc",
      },
    ],
    take: LEAVE_BALANCE_EMPLOYEE_SEARCH_LIMIT,
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      workEmail: true,
      department: {
        select: {
          name: true,
        },
      },
    },
  });

  return attachLeaveSummaries(employees.map(mapEmployeeMatch));
}

export async function getLeaveBalanceEmployee(
  employeeId: string,
  options?: { includeLeaveSummary?: boolean },
): Promise<LeaveBalanceEmployeeMatch | null> {
  const employee = await prisma.employee.findFirst({
    where: {
      id: employeeId,
      isArchived: false,
      ...staffOnlyEmployeeWhere(),
    },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      workEmail: true,
      department: {
        select: {
          name: true,
        },
      },
    },
  });

  if (!employee) {
    return null;
  }

  const match = mapEmployeeMatch(employee);
  if (options?.includeLeaveSummary === false) {
    return match;
  }

  const [withSummary] = await attachLeaveSummaries([match]);
  return withSummary ?? match;
}

export type CurrentContractLeaveYearEditorRow = {
  yearIndex: number;
  periodStart: string;
  periodEnd: string | null;
  vacationDays: string | null;
  personalDays: string | null;
  additionalVacationDays: string | null;
  sickDays: string | null;
};

export type CurrentContractLeaveEntitlementData = {
  employeeId: string;
  contractId: string;
  contractNumber: string | null;
  startDate: string;
  endDate: string | null;
  hireDate: string | null;
  vacationLeaveDaysOverride: string | null;
  sickLeaveDaysOverride: string | null;
  leaveMilestoneCompletedYears: number | null;
  leaveMilestoneAdditionalDays: string | null;
  leaveYears: CurrentContractLeaveYearEditorRow[];
};

export async function getCurrentContractLeaveEntitlementData(
  employeeId: string,
): Promise<CurrentContractLeaveEntitlementData | null> {
  const contract = await prisma.employmentContract.findFirst({
    where: {
      employeeId,
      isCurrent: true,
      status: "ACTIVE",
    },
    select: {
      id: true,
      contractNumber: true,
      startDate: true,
      endDate: true,
      vacationLeaveDaysOverride: true,
      sickLeaveDaysOverride: true,
      leaveMilestoneCompletedYears: true,
      leaveMilestoneAdditionalDays: true,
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
      employee: {
        select: {
          hireDate: true,
        },
      },
    },
    orderBy: {
      startDate: "desc",
    },
  });

  if (!contract) {
    return null;
  }

  const periods = splitContractIntoLeaveYears(
    contract.startDate,
    contract.endDate,
  );
  const storedByIndex = new Map(
    contract.leaveYears.map((year) => [year.yearIndex, year]),
  );

  return {
    employeeId,
    contractId: contract.id,
    contractNumber: contract.contractNumber,
    startDate: contract.startDate.toISOString().slice(0, 10),
    endDate: contract.endDate?.toISOString().slice(0, 10) ?? null,
    hireDate: contract.employee.hireDate?.toISOString().slice(0, 10) ?? null,
    vacationLeaveDaysOverride:
      contract.vacationLeaveDaysOverride?.toString() ?? null,
    sickLeaveDaysOverride: contract.sickLeaveDaysOverride?.toString() ?? null,
    leaveMilestoneCompletedYears: contract.leaveMilestoneCompletedYears,
    leaveMilestoneAdditionalDays:
      contract.leaveMilestoneAdditionalDays?.toString() ?? null,
    leaveYears: periods.map((period) => {
      const stored = storedByIndex.get(period.yearIndex);
      return {
        yearIndex: period.yearIndex,
        periodStart: period.periodStart.toISOString().slice(0, 10),
        periodEnd: period.periodEnd?.toISOString().slice(0, 10) ?? null,
        vacationDays: stored?.vacationDays?.toString() ?? null,
        personalDays: stored?.personalDays?.toString() ?? null,
        additionalVacationDays:
          stored?.additionalVacationDays?.toString() ?? null,
        sickDays: stored?.sickDays?.toString() ?? null,
      };
    }),
  };
}

function contractLeaveTypeKey(contractId: string, leaveTypeId: string): string {
  return `${contractId}:${leaveTypeId}`;
}

function utcCalendarDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function isDateWithinCycle(
  asOf: Date,
  cycleStart: Date,
  cycleEnd: Date,
): boolean {
  const day = utcCalendarDay(asOf).getTime();
  const start = utcCalendarDay(cycleStart).getTime();
  const end = utcCalendarDay(cycleEnd).getTime();

  return day >= start && day <= end;
}

export async function getContractLeaveBalances(
  options: GetContractLeaveBalancesOptions,
): Promise<ContractLeaveBalanceRecord[]> {
  const asOf = new Date();

  await reconcileEmploymentContractsForEmployee(options.employeeId);

  // Only the live ACTIVE employment contract drives leave balance display.
  // Amended / renewed predecessors are marked `isCurrent: false` + SUPERSEDED
  // and retain historical balance rows in the DB — hide those from this UI.
  const [balances, approvedRequests] = await Promise.all([
    prisma.employeeLeaveBalance.findMany({
      where: {
        supersededAt: null,
        employeeId: options.employeeId,
        contract: liveEmploymentContractWhere,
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
        employeeId: true,
        contractId: true,
        leaveTypeId: true,
        cycleStart: true,
        cycleEnd: true,
        openingBalance: true,
        entitlement: true,
        accrued: true,
        carriedForward: true,
        adjustments: true,
        reserved: true,
        taken: true,
        expired: true,
        availableBalance: true,
        employee: {
          select: {
            employeeNumber: true,
            firstName: true,
            lastName: true,
          },
        },
        leaveYearBasis: true,
        contract: {
          select: {
            contractNumber: true,
            isCurrent: true,
            startDate: true,
          },
        },
        leaveType: {
          select: {
            code: true,
            name: true,
            category: true,
            carryForwardAllowed: true,
          },
        },
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        employeeId: options.employeeId,
        status: LeaveRequestStatus.APPROVED,
        contract: liveEmploymentContractWhere,
      },
      select: {
        leaveBalanceId: true,
        contractId: true,
        leaveTypeId: true,
        startDate: true,
        requestedQuantity: true,
        extendedQuantity: true,
        ownBalanceQuantity: true,
      },
    }),
  ]);

  const approvedNotYetStartedByBalanceId = new Map<string, number>();
  const approvedNotYetStartedByContractLeaveType = new Map<string, number>();

  for (const request of approvedRequests) {
    if (isLeavePeriodStarted(request.startDate, asOf)) {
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

    const key = contractLeaveTypeKey(request.contractId, request.leaveTypeId);
    approvedNotYetStartedByContractLeaveType.set(
      key,
      (approvedNotYetStartedByContractLeaveType.get(key) ?? 0) + quantity,
    );
  }

  return balances.map((balance) => {
    const approvedNotYetStarted =
      (approvedNotYetStartedByBalanceId.get(balance.id) ?? 0) +
      (approvedNotYetStartedByContractLeaveType.get(
        contractLeaveTypeKey(balance.contractId, balance.leaveTypeId),
      ) ?? 0);
    const split = splitLeaveTakenForDisplay(
      balance.taken.toString(),
      String(approvedNotYetStarted),
    );

    return {
      id: balance.id,
      employeeId: balance.employeeId,
      employeeNumber: balance.employee.employeeNumber,
      employeeName: `${balance.employee.firstName} ${balance.employee.lastName}`,
      contractId: balance.contractId,
      contractNumber: balance.contract.contractNumber,
      contractIsCurrent: balance.contract.isCurrent,
      cycleStart: balance.cycleStart.toISOString(),
      cycleEnd: balance.cycleEnd.toISOString(),
      isCurrentCycle: isDateWithinCycle(
        asOf,
        balance.cycleStart,
        balance.cycleEnd,
      ),
      isLaterCycle:
        utcCalendarDay(balance.cycleStart).getTime() >
        utcCalendarDay(asOf).getTime(),
      leaveYearLabel:
        balance.leaveYearBasis === "CONTRACT_YEAR"
          ? `Contract year ${contractYearIndex(balance.contract.startDate, balance.cycleStart)}`
          : balance.leaveYearBasis
            ? `Leave year ${balance.cycleStart.toISOString().slice(0, 10)} to ${balance.cycleEnd.toISOString().slice(0, 10)}`
            : null,
      leaveTypeId: balance.leaveTypeId,
      leaveTypeCode: balance.leaveType.code,
      leaveTypeName: balance.leaveType.name,
      leaveTypeCategory: balance.leaveType.category,
      carryForwardAllowed: balance.leaveType.carryForwardAllowed,
      openingBalance: balance.openingBalance.toString(),
      entitlement: balance.entitlement.toString(),
      accrued: balance.accrued.toString(),
      carriedForward: balance.carriedForward.toString(),
      adjustments: balance.adjustments.toString(),
      reserved: balance.reserved.toString(),
      approved: split.approved,
      taken: split.taken,
      expired: balance.expired.toString(),
      availableBalance: balance.availableBalance.toString(),
    };
  });
}
