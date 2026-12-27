import { prisma } from "@/lib/prisma";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import { getLeaveRules, getWaivedWaitingPeriodLeaveTypeIds } from "@/src/modules/hr/data/get-leave-rules";
import {
  resolveYearScopedBalanceAmounts,
  type ContractYearEntitlementRow,
} from "@/src/modules/hr/lib/contract-year-leave-display";
import {
  buildLeaveYouCanTake,
  describePersonalLeaveRule,
  leaveUsableFrom,
  lockedYearAllowance,
  personalFirstMonthsEnd,
  yearGrantsForBalance,
  type LeaveYouCanTakeItem,
} from "@/src/modules/hr/lib/leave-rules";
import { getProfileAssignments } from "@/src/modules/hr/data/get-leave-terms";
import { leaveChoiceFrom } from "@/src/modules/hr/lib/employment-profile";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";

export type LeaveYouCanTake = {
  items: LeaveYouCanTakeItem[];
  personalTakesFromVacation: boolean;
  /** The organisation's personal-leave rule in one line. */
  personalRuleText: string;
};

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * The person's current contract: each leave type they hold, whether they can
 * apply for it now, and how many days. Read only, for the profile and My Leave.
 */
export async function getLeaveYouCanTake(employeeId: string, asOf: Date = new Date()): Promise<LeaveYouCanTake | null> {
  const contract = await prisma.employmentContract.findFirst({
    where: { employeeId, ...liveEmploymentContractWhere },
    orderBy: { startDate: "desc" },
    select: {
      id: true,
      startDate: true,
      employee: { select: { organizationId: true } },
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
  });
  if (!contract) return null;

  const [profileAssignments, balances, rules, waived, usage] = await Promise.all([
    getProfileAssignments(employeeId),
    prisma.employeeLeaveBalance.findMany({
      where: {
        contractId: contract.id,
        supersededAt: null,
        cycleStart: { lte: asOf },
        leaveType: { isActive: true, requiresBalance: true },
      },
      orderBy: [{ cycleStart: "desc" }],
      select: {
        leaveTypeId: true,
        cycleStart: true,
        cycleEnd: true,
        entitlement: true,
        reserved: true,
        taken: true,
        availableBalance: true,
        leaveYearBasis: true,
        leaveType: {
          select: {
            name: true,
            code: true,
            category: true,
            sortOrder: true,
            waitBeforeUseMonths: true,
            waitCountsEachYear: true,
          },
        },
      },
    }),
    getLeaveRules(contract.employee.organizationId),
    getWaivedWaitingPeriodLeaveTypeIds(contract.id),
    getEmployeeLeaveYearUsage(employeeId, contract.id),
  ]);

  const leaveYears: ContractYearEntitlementRow[] = contract.leaveYears.map((year) => ({
    yearIndex: year.yearIndex,
    periodStart: isoDay(year.periodStart),
    periodEnd: year.periodEnd ? isoDay(year.periodEnd) : null,
    vacationDays: year.vacationDays?.toString() ?? null,
    personalDays: year.personalDays?.toString() ?? null,
    additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
    sickDays: year.sickDays?.toString() ?? null,
  }));
  const today = isoDay(asOf);
  const currentYear =
    leaveYears.find((year) => year.periodStart <= today && (year.periodEnd == null || year.periodEnd >= today)) ?? null;

  // The year in progress for each leave type (rows are newest first).
  const seen = new Set<string>();
  const current = balances
    .filter((row) => {
      if (seen.has(row.leaveTypeId)) return false;
      seen.add(row.leaveTypeId);
      return true;
    })
    .sort((a, b) => a.leaveType.sortOrder - b.leaveType.sortOrder || a.leaveType.name.localeCompare(b.leaveType.name));

  const firstMonthsEnd = personalFirstMonthsEnd(rules, contract.startDate);
  const personalTakesFromVacation =
    rules.personalFromVacation === "ALWAYS" ||
    (rules.personalFromVacation === "CONTRACT" && currentYear?.personalDays != null) ||
    (firstMonthsEnd != null && isoDay(asOf) < isoDay(firstMonthsEnd));

  const rows = current.map((balance) => {
    const scoped = resolveYearScopedBalanceAmounts({
      leaveTypeCategory: balance.leaveType.category,
      leaveTypeCode: balance.leaveType.code,
      leaveYears,
      // A leave-year / contract-year row is already that year (as on the leave form).
      currentYearIndex: balance.leaveYearBasis ? null : (currentYear?.yearIndex ?? null),
      usage,
      ledger: {
        entitlement: balance.entitlement.toString(),
        reserved: balance.reserved.toString(),
        taken: balance.taken.toString(),
        availableBalance: balance.availableBalance.toString(),
      },
    });
    const eachYear = balance.leaveType.waitCountsEachYear && !waived.has(balance.leaveTypeId);
    const usableFrom =
      waived.has(balance.leaveTypeId) || balance.leaveType.waitCountsEachYear
        ? null
        : leaveUsableFrom(contract.startDate, balance.leaveType.waitBeforeUseMonths);
    // Each-year wait: this year's allowance (years already started) that has
    // not opened yet. Future years are not in the year-scoped figure.
    const locked = eachYear
      ? lockedYearAllowance({
          waitBeforeUseMonths: balance.leaveType.waitBeforeUseMonths,
          years: yearGrantsForBalance({
            category: balance.leaveType.category,
            cycleStart: balance.cycleStart,
            cycleEnd: balance.cycleEnd,
            entitlement: Number(balance.entitlement.toString()),
            contractYears: contract.leaveYears.map((year) => ({
              periodStart: year.periodStart,
              vacationDays: year.vacationDays?.toString() ?? null,
              additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
              personalDays: year.personalDays?.toString() ?? null,
              sickDays: year.sickDays?.toString() ?? null,
            })),
          }).filter((year) => year.start.getTime() <= asOf.getTime()),
          on: asOf,
        })
      : null;
    return {
      leaveTypeId: balance.leaveTypeId,
      leaveTypeName: leaveChoiceFrom(profileAssignments, balance.leaveTypeId, today)?.name ?? balance.leaveType.name,
      category: balance.leaveType.category,
      available: Number(scoped.availableBalance) || 0,
      usableFrom: usableFrom ? isoDay(usableFrom) : null,
      lockedDays: locked?.lockedDays ?? 0,
      lockedOpensOn: locked?.opensOn ? isoDay(locked.opensOn) : null,
    };
  });

  return {
    items: buildLeaveYouCanTake({
      rows,
      personalTakesFromVacation,
      asOf,
      personalWindow: firstMonthsEnd
        ? { endsOn: isoDay(firstMonthsEnd), afterwards: rules.personalAfterFirstMonths }
        : null,
      // Only leave the person's employment profile offers (no profile: all of it).
      // After the sums: personal leave is still limited by the vacation it uses.
    }).filter((item) => leaveChoiceFrom(profileAssignments, item.leaveTypeId, today) != null),
    personalTakesFromVacation,
    personalRuleText: describePersonalLeaveRule(rules),
  };
}
