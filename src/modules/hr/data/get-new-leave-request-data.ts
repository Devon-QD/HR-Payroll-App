import type { LeaveBalanceLink } from "@/src/modules/hr/lib/leave-balance-link";
import { prisma } from "@/lib/prisma";
import { getLeaveEventHistory, getLeaveEventVersions } from "@/src/modules/hr/data/leave-event-access";
import { getLeaveRules, getWaivedWaitingPeriodLeaveTypeIds } from "@/src/modules/hr/data/get-leave-rules";
import {
  describePersonalLeaveRule,
  leaveUsableFrom,
  lockedYearAllowance,
  personalFirstMonthsEnd,
  yearGrantsForBalance,
} from "@/src/modules/hr/lib/leave-rules";
import { chooseLeaveWorkflow } from "@/src/modules/governance/services/leave-entry";
import { getProfileAssignments } from "@/src/modules/hr/data/get-leave-terms";
import { leaveChoiceFrom, leaveNameOn } from "@/src/modules/hr/lib/employment-profile";
import { todayIsoDate } from "@/src/lib/today";
import { getLeaveCoverOptions } from "@/src/modules/hr/data/leave-cover";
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
import {
  ensureRollingLeaveCyclesForContract,
  projectUnopenedLeaveYears,
} from "@/src/modules/hr/services/rolling-leave-cycles";
import {
  contractYearIndex,
  utcDay,
} from "@/src/modules/hr/lib/leave-year";
import {
  reconcileEmploymentContractsForEmployee,
  liveEmploymentContractWhere,
} from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { LEAVE_DOCUMENT_RULES_SELECT, toLeaveDocumentRule, type LeaveDocumentRuleSet } from "@/src/modules/hr/lib/leave-document-rules";
import { historyMonthsFor, loadLeaveDocumentContext } from "@/src/modules/hr/services/evaluate-leave-documents";

export type GetNewLeaveRequestDataOptions = {
  /** Employee the leave request is for. */
  employeeId: string;
  /** Actor creating the request (for balance generation audit). */
  actingUserId: string;
  /** Must match the employee's organization. */
  organizationId: string;
  mode: LeaveRequestMode;
  /** A returned request being corrected: its leave stays on the form even if the profile no longer offers it. */
  keepLeaveTypeId?: string | null;
  /** HR can record past approved leave of any type, so list what the profile leaves out too (marked, last). */
  includeNotOffered?: boolean;
  /**
   * The person's earlier leave for events, to show what is left of each. Only
   * for the person and HR: a supervisor filing for someone is not told.
   */
  includeEventHistory?: boolean;
};

const LEAVE_TYPE_SELECT = {
  code: true,
  name: true,
  category: true,
  documentRulesMatch: true,
  missingDocumentMode: true,
  documentDueDays: true,
  documentReminderDays: true,
  allowsDocumentWaiver: true,
  documentRules: LEAVE_DOCUMENT_RULES_SELECT,
  minimumNoticeDays: true,
  maximumConsecutiveDays: true,
  requiresBalance: true,
  allowsNegativeBalance: true,
  chargesWeekendBetween: true,
  countsCalendarDays: true,
  balanceLink: true,
  linkedLeaveType: { select: { id: true, name: true } },
  waitBeforeUseMonths: true,
  waitCountsEachYear: true,
} as const;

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
        carriedForward: true,
        leaveYearBasis: true,
        contract: {
          select: {
            contractNumber: true,
            jobTitle: true,
            startDate: true,
            endDate: true,
          },
        },
        leaveType: {
          select: LEAVE_TYPE_SELECT,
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

  // The person's employment profile (none: every leave type, as before).
  const profileAssignments = await getProfileAssignments(employee.id);
  const today = todayIsoDate();
  const choiceFor = (leaveTypeId: string) => {
    const choice = leaveChoiceFrom(profileAssignments, leaveTypeId, today);
    if (choice || (leaveTypeId !== options.keepLeaveTypeId && !options.includeNotOffered)) return choice;
    return {
      name: null,
      helpText: options.includeNotOffered ? "Not part of this person's employment profile. Only past approved leave can be recorded." : null,
      sortOrder: Number.MAX_SAFE_INTEGER,
    };
  };

  // One balance per leave type for the picker: the year containing today
  // (not a later year opened early for leave booked ahead), else the first.
  const todayTime = utcDay(new Date()).getTime();
  const pickedByType = new Map<string, (typeof balances)[number]>();
  for (const balance of balances) {
    const current = pickedByType.get(balance.leaveTypeId);
    if (!current || preferForToday(balance, current, todayTime)) {
      pickedByType.set(balance.leaveTypeId, balance);
    }
  }
  const dedupedBalances = balances.filter(
    (balance) =>
      pickedByType.get(balance.leaveTypeId) === balance &&
      // Offered below without one, even if an old balance is still there.
      balance.leaveType.requiresBalance &&
      choiceFor(balance.leaveTypeId) != null,
  );

  // Leave without a balance: chosen by its type, against the live contract.
  const typesWithoutBalance = currentContract
    ? (
        await prisma.leaveType.findMany({
          where: { organizationId: employee.organizationId, isActive: true, requiresBalance: false },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, ...LEAVE_TYPE_SELECT },
        })
      ).filter((type) => choiceFor(type.id) != null)
    : [];

  // Every leave year of the live contract (open now, opened early, or not
  // opened yet) so the form can show the year a request falls in and its
  // allowance. Years not opened yet open when leave is booked in them.
  const leaveYearWindows = currentContract
    ? await loadLeaveYearWindows({
        balances: balances.filter(
          (balance) => balance.contractId === currentContract.id,
        ),
        contractId: currentContract.id,
        contractStart: currentContract.startDate,
        contractEnd: currentContract.endDate,
        // Every year of a fixed-term contract; open-ended: the next 18 months.
        through: currentContract.endDate ?? previewEnd,
      })
    : [];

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
              leaveYearBasis: true,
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
                leaveYearBasis: true,
              },
            }));
          if (!vacBalance) {
            return null;
          }
          return {
            balanceId: vacBalance.id,
            leaveTypeId: vacBalance.leaveTypeId,
            leaveTypeCode: vacationType.code,
            leaveTypeName: leaveNameOn(profileAssignments, vacationType, today),
            availableBalance: vacBalance.availableBalance.toString(),
            byLeaveYear: vacBalance.leaveYearBasis != null,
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
  const leaveMode = (await getWorkflowEngineSettings(employee.organizationId)).leaveMode;
  const engineCanRoute =
    leaveMode === "GOVERNANCE"
      ? (await chooseLeaveWorkflow({ organizationId: employee.organizationId, employeeId: employee.id, category: "VACATION" })).ok
      : !supervisor?.supervisorUserId && leaveMode === "AUTHORITATIVE"
      ? (
          await resolveLeaveEngineRoute({
            organizationId: employee.organizationId,
            employeeId: employee.id,
            category: "VACATION",
          })
        ).route.ok
      : false;

  const [leaveRules, waivedLeaveTypeIds] = await Promise.all([
    getLeaveRules(employee.organizationId),
    currentContract
      ? getWaivedWaitingPeriodLeaveTypeIds(currentContract.id)
      : Promise.resolve(new Set<string>()),
  ]);

  const coverOptions = await getLeaveCoverOptions({
    organizationId: options.organizationId,
    employeeId: employee.id,
  });

  // The form shows what document is needed as the dates are chosen, judged
  // the same way the server judges it when the request is sent.
  const documentContext = await loadLeaveDocumentContext({
    organizationId: employee.organizationId,
    employeeId: employee.id,
    months: Math.max(13, ...[...dedupedBalances.map((balance) => balance.leaveType), ...typesWithoutBalance].map((type) => historyMonthsFor(toRuleSet(type)))),
    around: null,
    rules: leaveRules,
  });

  const [eventVersions, eventHistory] = await Promise.all([
    getLeaveEventVersions([...dedupedBalances.map((balance) => balance.leaveTypeId), ...typesWithoutBalance.map((type) => type.id)]),
    options.mode === "self" || options.includeEventHistory ? getLeaveEventHistory(employee.id) : null,
  ]);

  // The other leave's days, also when the person's profile doesn't offer that leave itself.
  const linkFor = (type: { category: string; balanceLink: LeaveBalanceLink | null; linkedLeaveType: { id: string; name: string } | null }) => {
    if (!type.balanceLink || !type.linkedLeaveType || type.category === "PERSONAL") return null;
    const today = Date.now();
    const rows = balances.filter((row) => row.leaveTypeId === type.linkedLeaveType!.id && (!currentContract || row.contractId === currentContract.id));
    const row = rows.reduce<(typeof rows)[number] | null>((best, candidate) => (!best || preferForToday(candidate, best, today) ? candidate : best), null);
    return { mode: type.balanceLink, leaveTypeId: type.linkedLeaveType.id, leaveTypeName: type.linkedLeaveType.name, available: row?.availableBalance.toString() ?? "0", cycleStart: row?.cycleStart.toISOString().slice(0, 10) ?? null };
  };

  const withBalance = dedupedBalances.map((balance) => {
    const yearScoped = resolveYearScopedBalanceAmounts({
      leaveTypeCategory: balance.leaveType.category,
      leaveTypeCode: balance.leaveType.code,
      leaveYears: mappedLeaveYears,
      // A leave-year / contract-year row is already that year: its own ledger.
      currentYearIndex: balance.leaveYearBasis
        ? null
        : (currentYear?.yearIndex ?? null),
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
      leaveTypeName: choiceFor(balance.leaveTypeId)?.name ?? balance.leaveType.name,
      /** What the employment profile says about this leave; null: nothing. */
      leaveTypeHelp: choiceFor(balance.leaveTypeId)?.helpText ?? null,
      leaveTypeCategory: balance.leaveType.category,
      /** Leave type choice: charge a weekend between two leave days. Null: sick leave only. */
      leaveTypeChargesWeekendBetween: balance.leaveType.chargesWeekendBetween,
      /** Every day counts, weekends and holidays too. */
      countsCalendarDays: balance.leaveType.countsCalendarDays,
      /** Days from another leave: how, which, and what is left there. */
      link: linkFor(balance.leaveType),
      documentRuleSet: toRuleSet(balance.leaveType),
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
      /**
       * Each-year wait: this year's days not open yet and when they open
       * (days carried over can be taken before then). Null: nothing locked.
       */
      yearWait: (() => {
        if (!balance.leaveType.waitCountsEachYear || waivedLeaveTypeIds.has(balance.leaveTypeId)) return null;
        const now = new Date();
        const locked = lockedYearAllowance({
          waitBeforeUseMonths: balance.leaveType.waitBeforeUseMonths,
          years: yearGrantsForBalance({
            category: balance.leaveType.category,
            cycleStart: balance.cycleStart,
            cycleEnd: balance.cycleEnd,
            entitlement: Number(balance.entitlement.toString()),
            contractYears: mappedLeaveYears,
          }).filter((year) => year.start.getTime() <= now.getTime()),
          on: now,
        });
        return locked.lockedDays > 0 && locked.opensOn
          ? { lockedDays: locked.lockedDays, opensOn: locked.opensOn.toISOString().slice(0, 10) }
          : null;
      })(),
      /** ISO day this leave can first be taken (waiting period); null: any time. */
      usableFrom: waivedLeaveTypeIds.has(balance.leaveTypeId) || balance.leaveType.waitCountsEachYear
        ? null
        : (leaveUsableFrom(balance.contract.startDate, balance.leaveType.waitBeforeUseMonths)
            ?.toISOString()
            .slice(0, 10) ?? null),
    };
  });
  const withoutBalance = typesWithoutBalance.map((type): (typeof withBalance)[number] => {
    const contract = currentContract!;
    const choice = choiceFor(type.id);
    return {
      // Not a balance id: the request is sent with the leave type's.
      id: `type:${type.id}`,
      contractId: contract.id,
      leaveTypeId: type.id,
      contractNumber: contract.contractNumber,
      positionTitle: positionTitle ?? contract.jobTitle,
      cycleStart: contract.startDate.toISOString(),
      cycleEnd: (contract.endDate ?? contract.startDate).toISOString(),
      leaveTypeCode: type.code,
      leaveTypeName: choice?.name ?? type.name,
      leaveTypeHelp: choice?.helpText ?? null,
      leaveTypeCategory: type.category,
      leaveTypeChargesWeekendBetween: type.chargesWeekendBetween,
      countsCalendarDays: type.countsCalendarDays,
      link: linkFor(type),
      documentRuleSet: toRuleSet(type),
      minimumNoticeDays: type.minimumNoticeDays,
      maximumConsecutiveDays: type.maximumConsecutiveDays?.toString() ?? null,
      requiresBalance: false,
      allowsNegativeBalance: false,
      entitlement: "0",
      reserved: "0",
      taken: "0",
      availableBalance: "0",
      yearScoped: false,
      yearIndex: null,
      rolledOverFromPriorYears: null,
      yearWait: null,
      usableFrom:
        waivedLeaveTypeIds.has(type.id) || type.waitCountsEachYear
          ? null
          : (leaveUsableFrom(contract.startDate, type.waitBeforeUseMonths)?.toISOString().slice(0, 10) ?? null),
    };
  });
  const orderOf = (leaveTypeId: string) => choiceFor(leaveTypeId)?.sortOrder ?? 0;

  return {
    mode: options.mode,
    /** Leave types given for an event, and what each asks. */
    eventVersions: Object.fromEntries(eventVersions),
    /** Null: this viewer isn't told; the server still counts it. */
    eventHistory,
    documentContext,
    personalFromVacation: leaveRules.personalFromVacation,
    // First-months rule: ISO first day after the personal-leave months of the
    // live contract (null for the other rules or without a contract).
    personalFirstMonthsEnd: (() => {
      const end = currentContract ? personalFirstMonthsEnd(leaveRules, currentContract.startDate) : null;
      return end ? end.toISOString().slice(0, 10) : null;
    })(),
    personalAfterFirstMonths: leaveRules.personalAfterFirstMonths,
    personalRuleText: describePersonalLeaveRule(leaveRules),
    shortNotice: leaveRules.shortNotice,
    shortNoticeMinimumDays: leaveRules.shortNoticeMinimumDays,
    sickLeaveEntry: leaveRules.sickLeaveEntry,
    coverOptions,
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
          balanceId: vacationBalanceRow.balanceId,
          leaveTypeId: vacationBalanceRow.leaveTypeId,
          leaveTypeCode: vacationBalanceRow.leaveTypeCode,
          leaveTypeName: vacationBalanceRow.leaveTypeName,
          // A leave-year row is already this year; else this contract year's
          // figure from the leave-year table.
          availableBalance: vacationBalanceRow.byLeaveYear
            ? vacationBalanceRow.availableBalance
            : (vacationYearAvailable ?? vacationBalanceRow.availableBalance),
        }
      : null,
    leaveYearWindows,
    /** What can be asked for: leave with a balance, then leave without one, or the profile's order. */
    balances: [...withBalance, ...withoutBalance].sort((a, b) => orderOf(a.leaveTypeId) - orderOf(b.leaveTypeId)),
  };
}

function toRuleSet(type: {
  documentRulesMatch: LeaveDocumentRuleSet["match"];
  missingDocumentMode: LeaveDocumentRuleSet["missingDocumentMode"];
  documentDueDays: number | null;
  documentReminderDays: number | null;
  allowsDocumentWaiver: boolean;
  documentRules: Parameters<typeof toLeaveDocumentRule>[0][];
}): LeaveDocumentRuleSet {
  return {
    match: type.documentRulesMatch,
    missingDocumentMode: type.missingDocumentMode,
    documentDueDays: type.documentDueDays,
    documentReminderDays: type.documentReminderDays,
    allowsDocumentWaiver: type.allowsDocumentWaiver,
    rules: type.documentRules.map(toLeaveDocumentRule),
  };
}

type PickableBalance = { cycleStart: Date; cycleEnd: Date };

/** True when `candidate` is a better "this year" row than `current`. */
function preferForToday(
  candidate: PickableBalance,
  current: PickableBalance,
  today: number,
): boolean {
  const contains = (row: PickableBalance) =>
    row.cycleStart.getTime() <= today && row.cycleEnd.getTime() >= today;
  if (contains(current)) {
    return false;
  }
  if (contains(candidate)) {
    return true;
  }
  const started = (row: PickableBalance) => row.cycleStart.getTime() <= today;
  if (started(candidate) !== started(current)) {
    return started(candidate);
  }
  // Both past: the latest; both later: the earliest.
  return started(candidate)
    ? candidate.cycleStart.getTime() > current.cycleStart.getTime()
    : candidate.cycleStart.getTime() < current.cycleStart.getTime();
}

export type LeaveYearWindow = {
  leaveTypeId: string;
  /** ISO day. */
  start: string;
  /** ISO day. */
  end: string;
  /** "Contract year 2" or "Leave year 1 Jan 2027 – 31 Dec 2027". */
  label: string;
  contractYear: number | null;
  /** The year's own allowance (not counting leave carried in). */
  allowance: string;
  carriedIn: string;
  /** What can still be booked in it; for a year not opened yet, its allowance. */
  available: string;
  /** False until leave is booked in it (or the year starts). */
  opened: boolean;
  /** This year is still ahead: carry from the year before is added later. */
  later: boolean;
};

async function loadLeaveYearWindows(input: {
  balances: {
    leaveTypeId: string;
    cycleStart: Date;
    cycleEnd: Date;
    entitlement: { toString(): string };
    carriedForward: { toString(): string };
    availableBalance: { toString(): string };
    leaveYearBasis: string | null;
  }[];
  contractId: string;
  contractStart: Date;
  contractEnd: Date | null;
  through: Date;
}): Promise<LeaveYearWindow[]> {
  const today = utcDay(new Date()).getTime();
  const iso = (value: Date) => value.toISOString().slice(0, 10);
  const label = (start: Date, end: Date, basis: string | null) =>
    basis === "CONTRACT_YEAR"
      ? `Contract year ${contractYearIndex(input.contractStart, start)}`
      : `Leave year ${iso(start)} to ${iso(end)}`;

  const windows: LeaveYearWindow[] = input.balances
    // Ended years cannot be booked any more.
    .filter((row) => row.cycleEnd.getTime() >= today && row.leaveYearBasis)
    .map((row) => ({
      leaveTypeId: row.leaveTypeId,
      start: iso(row.cycleStart),
      end: iso(row.cycleEnd),
      label: label(row.cycleStart, row.cycleEnd, row.leaveYearBasis),
      contractYear:
        row.leaveYearBasis === "CONTRACT_YEAR"
          ? contractYearIndex(input.contractStart, row.cycleStart)
          : null,
      allowance: row.entitlement.toString(),
      carriedIn: row.carriedForward.toString(),
      available: row.availableBalance.toString(),
      opened: true,
      later: row.cycleStart.getTime() > today,
    }));

  try {
    const projected = await projectUnopenedLeaveYears(
      input.contractId,
      input.through,
    );
    for (const grant of projected) {
      if (grant.cycle.end.getTime() < today) {
        continue;
      }
      windows.push({
        leaveTypeId: grant.leaveType.id,
        start: iso(grant.cycle.start),
        end: iso(grant.cycle.end),
        label: label(grant.cycle.start, grant.cycle.end, grant.leaveType.basis),
        contractYear: grant.contractYear,
        allowance: String(grant.entitlementDays),
        carriedIn: "0",
        available: String(grant.entitlementDays),
        opened: false,
        later: grant.cycle.start.getTime() > today,
      });
    }
  } catch (error) {
    console.error("Unable to project later leave years:", error);
  }

  return windows.sort((a, b) => a.start.localeCompare(b.start));
}

/** Convenience loader for the authenticated employee's own leave form. */
export async function getSelfNewLeaveRequestData(
  options: { keepLeaveTypeId?: string | null } = {},
) {
  const user = await requireCurrentUser();

  if (!user.employeeId || !user.organizationId) {
    return null;
  }

  return getNewLeaveRequestData({
    employeeId: user.employeeId,
    actingUserId: user.id,
    organizationId: user.organizationId,
    mode: "self",
    keepLeaveTypeId: options.keepLeaveTypeId,
  });
}

export type NewLeaveRequestData = NonNullable<
  Awaited<ReturnType<typeof getNewLeaveRequestData>>
>;
