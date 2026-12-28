import { Prisma } from "@/generated/prisma/client";
import { linkedLeaveRefusal, planLinkedLeave } from "@/src/modules/hr/lib/leave-balance-link";
import { getLeaveRules, getWaivedWaitingPeriodLeaveTypeIds } from "@/src/modules/hr/data/get-leave-rules";
import { todayIsoDate } from "@/src/lib/today";
import {
  checkLeaveNotice,
  eachYearWaitMessage,
  lockedYearAllowance,
  yearGrantsForBalance,
  personalAfterFirstMonthsMessage,
  personalFirstMonthsEnd,
  sickLeaveAheadMessage,
  waitingPeriodMessage,
} from "@/src/modules/hr/lib/leave-rules";
import { prisma } from "@/lib/prisma";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { planExtendedSickLeave, type AssumedSickPerson } from "@/src/modules/hr/services/plan-extended-sick-leave";
import { leaveBalanceCycleKey } from "@/src/modules/hr/lib/leave-balance-cycle-key";
import {
  assertPersonalLeaveSliceFits,
  planPersonalLeaveFromVacation,
} from "@/src/modules/hr/lib/personal-leave-from-vacation";
import type { LeaveAbsenceRecord, LeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import { evaluateLeaveDocuments } from "@/src/modules/hr/services/evaluate-leave-documents";
import { calculateLeaveDays } from "@/src/modules/hr/services/calculate-leave-days";
import {
  postedLinkedBalanceId,
  findContractVacationLeaveBalance,
  resolveVacationLeaveTypeId,
} from "@/src/modules/hr/services/apply-vacation-slice-movement";
import { resolveLeaveEvent, type CheckedLeaveEvent } from "@/src/modules/hr/services/leave-event";
import type { LeaveEventAnswer, LeaveEventRecord } from "@/src/modules/hr/lib/leave-event";
import { openLeaveYearForDate } from "@/src/modules/hr/services/rolling-leave-cycles";


/** Short notice is allowed, but the reason box is empty or too short. */
export class ShortNoticeReasonRequiredError extends Error {
  readonly field = "shortNoticeReason";
}

type Db = Prisma.TransactionClient | typeof prisma;

type BalanceForDates = {
  id: string;
  availableBalance: Prisma.Decimal;
  entitlement: Prisma.Decimal;
  cycleStart: Date;
  cycleEnd: Date;
};

/**
 * Trying a policy (Leave Policy Studio, step 7): what stands in for saved
 * records. With it, nothing is opened or written, and balances come only
 * from here.
 */
export type LeaveAssumptions = {
  /** A made-up person has no contract saved. */
  contract?: { organizationId: string; startDate: Date; endDate: Date | null };
  balanceOn(leaveTypeId: string, on: Date): Promise<BalanceForDates | null>;
  /** Earlier leave of the person that is only assumed. */
  history: LeaveAbsenceRecord[];
  events: LeaveEventRecord[];
  /** A made-up person: when their service counts from. */
  serviceFrom?: string;
  person?: AssumedSickPerson;
};

export type ValidatedContractLeaveRequest = {
  /** Asked at short notice with a reason (Leave rules); null = enough notice. */
  shortNotice?: { reason: string; daysGiven: number } | null;
  employeeId: string;
  contractId: string;
  leaveTypeId: string;
  leaveBalanceId: string | null;
  requestedQuantity: Prisma.Decimal;
  /** The leave rules check (documents needed and why), saved on the request. */
  evaluation: LeaveEvaluation;
  days: {
    leaveDate: Date;
    quantity: Prisma.Decimal;
    isWorkingDay: boolean;
    isPublicHoliday: boolean;
    /** Sick leave past the balance: EXTENDED from the first day past it. */
    portion?: "ORDINARY" | "EXTENDED" | null;
  }[];
  /**
   * Quantity also reserved/taken on the VACATION balance for PERSONAL slice
   * requests. Null when this request does not deduct vacation.
   * Requires prisma generate after LeaveRequest.vacationSliceQuantity lands.
   */
  vacationSliceQuantity: Prisma.Decimal | null;
  /** Vacation balance id when vacationSliceQuantity is set; else null. */
  vacationLeaveBalanceId: string | null;
  /** The other leave those days come from; null = vacation (personal leave). */
  linkedLeaveTypeId: string | null;
  /** Days from its own balance when the rest came from the other leave; null = all. */
  ownBalanceQuantity: Prisma.Decimal | null;
  /**
   * Sick leave (step 3): the open case it carries on, and the days past the
   * balance under a sick leave policy. Null for every other leave.
   */
  sick: {
    joinCaseId: string | null;
    extendedQuantity: Prisma.Decimal | null;
    extendedFrom: Date | null;
    openCaseVersionId: string | null;
  } | null;
  /** Leave given for an event: private, saved apart from the request. Null: none asked. */
  event: CheckedLeaveEvent | null;
};

type ContractLeaveYearRow = {
  periodStart: Date;
  periodEnd: Date | null;
  personalDays: Prisma.Decimal | null;
  vacationDays: Prisma.Decimal | null;
  additionalVacationDays: Prisma.Decimal | null;
  sickDays: Prisma.Decimal | null;
};

/** The contract's leave-year rows (allowances per year), oldest first. */
async function loadContractLeaveYears(
  contractId: string,
  db: Db,
): Promise<ContractLeaveYearRow[]> {
  return db.employmentContractLeaveYear.findMany({
    where: { contractId },
    select: {
      periodStart: true,
      periodEnd: true,
      personalDays: true,
      vacationDays: true,
      additionalVacationDays: true,
      sickDays: true,
    },
    orderBy: { yearIndex: "asc" },
  });
}

function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function isLaterYear(cycleStart: Date): boolean {
  const now = new Date();
  return (
    cycleStart.getTime() >
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
}

/** Leave may not straddle two leave years: each year has its own balance. */
export function leaveYearCrossingMessage(cycleEnd: Date): string {
  const nextStart = new Date(cycleEnd);
  nextStart.setUTCDate(nextStart.getUTCDate() + 1);
  return (
    `This leave crosses into the next leave year, which starts ${isoDay(nextStart)}. ` +
    `Book it as two requests: one ending ${isoDay(cycleEnd)} and one starting ${isoDay(nextStart)}.`
  );
}

/**
 * The balance a request draws from. A fixed-term contract on the original
 * single contract-period cycle matches that window exactly (unchanged);
 * otherwise the leave-year cycle containing the first day of leave.
 */
export async function findLeaveBalanceForDates(input: {
  contractId: string;
  leaveTypeId: string;
  contractStart: Date;
  contractEnd: Date | null;
  startDate: Date;
}, db: Db, assume?: LeaveAssumptions): Promise<BalanceForDates | null> {
  if (assume) return assume.balanceOn(input.leaveTypeId, input.startDate);

  const select = {
    id: true,
    availableBalance: true,
    entitlement: true,
    cycleStart: true,
    cycleEnd: true,
  } as const;

  if (input.contractEnd) {
    const exact = await db.employeeLeaveBalance.findFirst({
      where: leaveBalanceCycleKey({
        contractId: input.contractId,
        leaveTypeId: input.leaveTypeId,
        cycleStart: input.contractStart,
        cycleEnd: input.contractEnd,
      }),
      select,
    });
    if (exact) {
      return exact;
    }
  }

  return db.employeeLeaveBalance.findFirst({
    where: {
      contractId: input.contractId,
      leaveTypeId: input.leaveTypeId,
      cycleStart: { lte: input.startDate },
      cycleEnd: { gte: input.startDate },
      supersededAt: null,
    },
    orderBy: { cycleStart: "desc" },
    select,
  });
}

/** Cycle window of the vacation balance that personal leave draws from. */
async function findVacationCycleForDates(input: {
  organizationId: string;
  contractId: string;
  contractStart: Date;
  contractEnd: Date | null;
  startDate: Date;
}, db: Db): Promise<{ cycleStart: Date; cycleEnd: Date }> {
  const vacationType = await resolveVacationLeaveTypeId(
    db,
    input.organizationId,
  );
  if (vacationType) {
    const row = await findLeaveBalanceForDates({
      ...input,
      leaveTypeId: vacationType.id,
    }, db);
    if (row) {
      return { cycleStart: row.cycleStart, cycleEnd: row.cycleEnd };
    }
  }
  // Falls through to findContractVacationLeaveBalance's clear error.
  return {
    cycleStart: input.contractStart,
    cycleEnd: input.contractEnd ?? input.contractStart,
  };
}

/**
 * True when new dates sit inside leave already approved: the same first day
 * and a last day no later. Such a change only gives days back.
 */
export function shortensApprovedLeave(
  dates: { startDate: Date; endDate: Date },
  approved: { startDate: Date; endDate: Date } | null | undefined,
): boolean {
  return (
    approved != null &&
    dates.startDate.getTime() === approved.startDate.getTime() &&
    dates.endDate.getTime() <= approved.endDate.getTime() &&
    dates.endDate.getTime() >= dates.startDate.getTime()
  );
}

export async function validateContractLeaveRequest({
  employeeId,
  contractId,
  leaveTypeId,
  startDate,
  endDate,
  skipNotice = false,
  shortNoticeReason,
  actorUserId = null,
  givesBack = null,
  approved = null,
  requestId = null,
  event: eventAnswer,
  pastRecord = false,
  firstAskedOn = null,
  assume,
  db = prisma,
}: {
  employeeId: string;
  contractId: string;
  leaveTypeId: string;
  startDate: Date;
  endDate: Date;
  /** When true, bypass minimumNoticeDays (historical / cutover entry). */
  skipNotice?: boolean;
  /**
   * The request form's short-notice reason. Undefined = no reason box here
   * (date changes): short notice is refused as before.
   */
  shortNoticeReason?: string | null;
  /** Who is booking (audit of a later leave year opened for this request). */
  actorUserId?: string | null;
  /** Changing dates: the days this request already took from the same balance. */
  givesBack?: {
    leaveBalanceId: string | null;
    quantity: Prisma.Decimal;
    vacationSliceQuantity: Prisma.Decimal | null;
  } | null;
  /**
   * Changing the dates of leave already approved: its approved first and last
   * day. Dates inside them (same first day, last day no later) only give days
   * back, so the rules about when leave may be taken (notice, waiting periods,
   * the first-months rule) are not asked again. Balance and limits still are.
   */
  approved?: { startDate: Date; endDate: Date } | null;
  /** Changing an existing request: it is left out of its own leave history. */
  requestId?: string | null;
  /** What the leave is for, where the leave type asks (leave given for an event). */
  event?: LeaveEventAnswer | null;
  /** HR is recording leave already approved on paper. */
  pastRecord?: boolean;
  /** Sent again after a correction: the day it was first sent. */
  firstAskedOn?: Date | null;
  /** Trying a policy: never given for a real request. */
  assume?: LeaveAssumptions;
  db?: Db;
}): Promise<ValidatedContractLeaveRequest> {
  const shortens = shortensApprovedLeave({ startDate, endDate }, approved);

  const contract = assume?.contract ? { ...assume.contract, id: contractId, employee: { organizationId: assume.contract.organizationId } } : await db.employmentContract.findFirst({
    where: {
      id: contractId,
      employeeId,
    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      employee: {
        select: {
          organizationId: true,
        },
      },
    },
  });

  if (!contract) {
    throw new Error("We couldn't use the contract you chose. Refresh the page and choose again.");
  }

  // Open-ended (permanent) contracts have no end date: leave is booked
  // against the leave-year cycle that contains it.
  if (
    startDate < contract.startDate ||
    (contract.endDate != null && endDate > contract.endDate)
  ) {
    throw new Error(
      "The leave request must fall entirely within the selected contract period.",
    );
  }

  const leaveType = await db.leaveType.findFirst({
    where: {
      id: leaveTypeId,
      isActive: true,
    },
    select: {
      id: true,
      category: true,
      requiresBalance: true,
      allowsNegativeBalance: true,
      chargesWeekendBetween: true,
      countsCalendarDays: true,
      balanceLink: true,
      linkedLeaveType: { select: { id: true, name: true } },
      maximumConsecutiveDays: true,
      minimumNoticeDays: true,
      name: true,
      waitBeforeUseMonths: true,
      waitCountsEachYear: true,
    },
  });

  if (!leaveType) {
    throw new Error("That leave type isn't available any more. Choose another leave type.");
  }

  // Waiting period: some leave (usually vacation) can only be taken after a
  // set number of months of the contract, unless HR recorded an override.
  const [leaveRules, waived] = await Promise.all([
    getLeaveRules(contract.employee.organizationId, db),
    getWaivedWaitingPeriodLeaveTypeIds(contractId, db, startDate),
  ]);

  // Sick leave is entered once the day has passed (Leave rules). Giving days
  // back is always fine, and trying a policy is about days ahead.
  if (!shortens && !assume) {
    const ahead = sickLeaveAheadMessage({
      category: leaveType.category,
      entry: leaveRules.sickLeaveEntry,
      endDate: isoDay(endDate),
      today: todayIsoDate(),
    });
    if (ahead) throw new Error(ahead);
  }

  // Notice: too little is refused, or (Leave rules) allowed with a reason.
  let shortNotice: { reason: string; daysGiven: number } | null = null;
  if (!skipNotice && !shortens) {
    const notice = checkLeaveNotice({
      requiredDays: leaveType.minimumNoticeDays,
      startDate,
      today: new Date(),
      rules: leaveRules,
      reason: shortNoticeReason,
    });
    if (notice.status === "REFUSED") {
      throw new Error(notice.message);
    }
    if (notice.status === "NEEDS_REASON") {
      throw new ShortNoticeReasonRequiredError(notice.message);
    }
    if (notice.status === "SHORT_ACCEPTED") {
      shortNotice = { reason: notice.reason, daysGiven: notice.daysGiven };
    }
  }
  // Each-year wait: checked against the balance below, not the contract start.
  const waitMessage = leaveType.waitCountsEachYear || shortens ? null : waitingPeriodMessage({
    leaveTypeName: leaveType.name,
    contractStart: contract.startDate,
    waitBeforeUseMonths: leaveType.waitBeforeUseMonths,
    leaveStart: startDate,
    waived: waived.has(leaveType.id),
  });
  if (waitMessage) {
    throw new Error(waitMessage);
  }

  const holidayDates = await getOrganizationHolidayDatesInRange({
    organizationId: contract.employee.organizationId,
    startDate,
    endDate,
    db,
  });

  const calculation = calculateLeaveDays({
    startDate,
    endDate,
    holidayDates,
    category: leaveType.category,
    chargesWeekendBetween: leaveType.chargesWeekendBetween,
    countsCalendarDays: leaveType.countsCalendarDays,
  });

  if (calculation.requestedQuantity.lte(0)) {
    throw new Error("The selected dates do not include any working days.");
  }

  if (
    leaveType.maximumConsecutiveDays &&
    calculation.requestedQuantity.gt(leaveType.maximumConsecutiveDays)
  ) {
    throw new Error(
      `This leave type permits a maximum of ${leaveType.maximumConsecutiveDays.toString()} consecutive ${leaveType.countsCalendarDays ? "calendar" : "working"} days.`,
    );
  }

  const event = await resolveLeaveEvent({
    employeeId,
    contractId,
    leaveTypeId,
    startDate,
    endDate,
    quantity: Number(calculation.requestedQuantity.toString()),
    requestId,
    answer: eventAnswer,
    pastRecord,
    shortens,
    assumedHistory: assume?.events,
    conditions: { waived: waived.has(leaveType.id), firstAskedOn, assumedServiceFrom: assume?.serviceFrom },
  }, db);

  // Leave dated in a later leave/contract year of this contract: that year's
  // balances are opened now (only missing rows; audited) so it can be booked.
  if (!assume) await openLeaveYearForDate(contractId, startDate, { actorUserId });

  // Leave without a balance never draws on one, even if an old one is still
  // there. A request that already took days from one keeps giving them back.
  const balance = leaveType.requiresBalance || givesBack?.leaveBalanceId
    ? await findLeaveBalanceForDates({
        contractId,
        leaveTypeId,
        contractStart: contract.startDate,
        contractEnd: contract.endDate,
        startDate,
      }, db, assume)
    : null;

  const sameBalance =
    balance != null && givesBack?.leaveBalanceId === balance.id;
  const available = balance
    ? sameBalance
      ? balance.availableBalance.plus(givesBack!.quantity)
      : balance.availableBalance
    : null;

  if (balance && endDate > balance.cycleEnd) {
    throw new Error(leaveYearCrossingMessage(balance.cycleEnd));
  }

  if (leaveType.requiresBalance && !balance) {
    throw new Error(
      "No leave balance exists for this contract and leave type.",
    );
  }

  // Days from another leave (step 4). Personal leave keeps its own rule below.
  const linkedType = leaveType.balanceLink && leaveType.category !== "PERSONAL" ? leaveType.linkedLeaveType : null;
  const linkedBalance = linkedType
    ? await findLeaveBalanceForDates({ contractId, leaveTypeId: linkedType.id, contractStart: contract.startDate, contractEnd: contract.endDate, startDate }, db, assume)
    : null;
  let linkPlan: ReturnType<typeof planLinkedLeave> | null = null;
  if (linkedType && leaveType.balanceLink) {
    if (!linkedBalance) throw new Error(`${leaveType.name} takes days from ${linkedType.name}, and this contract has no balance of it. Ask HR to check the balance.`);
    if (endDate > linkedBalance.cycleEnd) throw new Error(leaveYearCrossingMessage(linkedBalance.cycleEnd));
    const back = requestId && givesBack?.vacationSliceQuantity && (await postedLinkedBalanceId(db, requestId, linkedType.id)) === linkedBalance.id ? givesBack.vacationSliceQuantity : new Prisma.Decimal(0);
    const left = { own: Number(available ?? 0), linked: Number(linkedBalance.availableBalance.plus(back)) };
    linkPlan = planLinkedLeave({ link: leaveType.balanceLink, days: Number(calculation.requestedQuantity), ownAvailable: left.own, ownMayGoBelowZero: leaveType.allowsNegativeBalance, linkedAvailable: left.linked });
    const refusal = linkedLeaveRefusal(leaveType.balanceLink, linkPlan, { own: leaveType.name, linked: linkedType.name }, left);
    if (refusal) throw new Error(refusal);
  }

  // Sick leave past its balance: extended days under a sick leave policy
  // (refused below as before when none covers the person). Also finds the
  // open sick leave case this request carries on.
  const sickPlan =
    leaveType.category === "SICK"
      ? await planExtendedSickLeave({
          organizationId: contract.employee.organizationId,
          employeeId,
          contractId,
          leaveTypeName: leaveType.name,
          startDate,
          endDate,
          days: calculation.days,
          available: balance && available ? available : null,
          mayGoPast: leaveType.requiresBalance && !leaveType.allowsNegativeBalance && balance != null,
          excludeRequestId: requestId,
          assumedPerson: assume?.person,
        }, db)
      : null;
  const days = sickPlan?.portions
    ? calculation.days.map((day, index) => ({ ...day, portion: sickPlan.portions![index] }))
    : calculation.days;
  // What this request takes from its balance (extended days take nothing).
  const drawnQuantity = linkPlan
    ? new Prisma.Decimal(linkPlan.own)
    : sickPlan?.extended
    ? calculation.requestedQuantity.minus(sickPlan.extended.quantity)
    : calculation.requestedQuantity;

  if (
    leaveType.requiresBalance &&
    balance &&
    !leaveType.allowsNegativeBalance &&
    drawnQuantity.gt(available!)
  ) {
    throw new Error(
      `The requested leave exceeds the available balance of ${available!.toString()} days` +
        (isLaterYear(balance.cycleStart)
          ? ` for the year starting ${isoDay(balance.cycleStart)}. ` +
            "Leave carried over from the current year is added to it when the current year ends."
          : "."),
    );
  }

  // Documents: the leave type's rules over the whole absence (Leave rules).
  const evaluation = await evaluateLeaveDocuments({
    organizationId: contract.employee.organizationId,
    employeeId,
    leaveTypeId,
    leaveTypeName: leaveType.name,
    category: leaveType.category,
    startDate,
    endDate,
    quantity: Number(calculation.requestedQuantity.toString()),
    excludeRequestId: requestId,
    leaveYear: balance ? { start: balance.cycleStart, end: balance.cycleEnd } : null,
    available: balance && available ? Number(available.toString()) : null,
    requiresBalance: leaveType.requiresBalance,
    eventNeedsDocument: event?.kind.needsDocument ?? false,
    assumedHistory: assume?.history,
  }, db);
  if (sickPlan?.extended) evaluation.sick = sickPlan.extended.evaluation;

  const leaveYears = await loadContractLeaveYears(contractId, db);

  // Each-year wait: this contract year's allowance opens after the set
  // months of the year; days carried over can be taken before that.
  if (
    !shortens &&
    leaveType.waitCountsEachYear &&
    leaveType.waitBeforeUseMonths &&
    balance &&
    available &&
    !waived.has(leaveType.id)
  ) {
    const locked = lockedYearAllowance({
      waitBeforeUseMonths: leaveType.waitBeforeUseMonths,
      years: yearGrantsForBalance({
        category: leaveType.category,
        cycleStart: balance.cycleStart,
        cycleEnd: balance.cycleEnd,
        entitlement: Number(balance.entitlement.toString()),
        contractYears: leaveYears.map((year) => ({
          periodStart: year.periodStart,
          vacationDays: year.vacationDays?.toString() ?? null,
          additionalVacationDays: year.additionalVacationDays?.toString() ?? null,
          personalDays: year.personalDays?.toString() ?? null,
          sickDays: year.sickDays?.toString() ?? null,
        })),
      }),
      on: startDate,
    });
    const yearMessage = eachYearWaitMessage({
      leaveTypeName: leaveType.name,
      requested: Number(drawnQuantity.toString()),
      available: Number(available.toString()),
      lockedDays: locked.lockedDays,
      opensOn: locked.opensOn,
      waitBeforeUseMonths: leaveType.waitBeforeUseMonths,
    });
    if (yearMessage) {
      throw new Error(yearMessage);
    }
  }
  const slicePlan = planPersonalLeaveFromVacation({
    leaveTypeCategory: leaveType.category,
    requestedQuantity: calculation.requestedQuantity.toString(),
    chargeableDays: calculation.days.map((day) => ({
      leaveDate: day.leaveDate,
      quantity: day.quantity.toString(),
    })),
    leaveYears: leaveYears.map((year) => ({
      periodStart: year.periodStart,
      periodEnd: year.periodEnd,
      personalDays:
        year.personalDays == null ? null : year.personalDays.toString(),
    })),
    mode: leaveRules.personalFromVacation,
    firstMonthsEnd: personalFirstMonthsEnd(leaveRules, contract.startDate),
  });

  // First-months rule: after those months personal leave may stop altogether.
  if (leaveType.category === "PERSONAL" && !shortens) {
    const afterMessage = personalAfterFirstMonthsMessage({
      rules: leaveRules,
      contractStart: contract.startDate,
      leaveEnd: endDate,
    });
    if (afterMessage) {
      throw new Error(afterMessage);
    }
  }

  let vacationSliceQuantity: Prisma.Decimal | null = null;
  let vacationLeaveBalanceId: string | null = null;

  if (slicePlan.vacationSliceQuantity != null) {
    // Fail clearly when vacation balance is missing — never invent one.
    const organizationId = contract.employee.organizationId;
    let vacationBalance: { id: string; availableBalance: Prisma.Decimal };
    if (assume) {
      const vacationType = await resolveVacationLeaveTypeId(db, organizationId);
      const assumed = vacationType ? await assume.balanceOn(vacationType.id, startDate) : null;
      if (!assumed) throw new Error("Personal leave comes out of vacation here, and there is no vacation balance for these dates.");
      vacationBalance = assumed;
    } else {
      const vacationCycle = await findVacationCycleForDates({ organizationId, contractId, contractStart: contract.startDate, contractEnd: contract.endDate, startDate }, db);
      vacationBalance = await findContractVacationLeaveBalance(db, { organizationId, contractId, cycleStart: vacationCycle.cycleStart, cycleEnd: vacationCycle.cycleEnd });
    }

    // Personal leave can be taken from the start of the contract, even while
    // vacation's waiting period runs: it still uses vacation days.
    assertPersonalLeaveSliceFits({
      personalRemaining: available ? available.toString() : "0",
      vacationRemaining: (sameBalance && givesBack?.vacationSliceQuantity
        ? vacationBalance.availableBalance.plus(givesBack.vacationSliceQuantity)
        : vacationBalance.availableBalance
      ).toString(),
      vacationSliceQuantity: slicePlan.vacationSliceQuantity,
    });

    vacationSliceQuantity = new Prisma.Decimal(slicePlan.vacationSliceQuantity);
    vacationLeaveBalanceId = vacationBalance.id;
  }

  // Some days, or all, come from the other leave.
  const usesUp = linkPlan != null && leaveType.balanceLink === "WHEN_USED_UP" && linkPlan.linked > 0;
  if (linkPlan && linkPlan.linked > 0) {
    vacationSliceQuantity = new Prisma.Decimal(linkPlan.linked);
    vacationLeaveBalanceId = linkedBalance!.id;
  }

  return {
    employeeId,
    contractId,
    leaveTypeId,
    // Nothing from its own balance: the request doesn't point at one.
    leaveBalanceId: linkPlan && linkPlan.own === 0 ? null : (balance?.id ?? null),
    linkedLeaveTypeId: linkPlan && linkPlan.linked > 0 ? linkedType!.id : null,
    ownBalanceQuantity: usesUp ? new Prisma.Decimal(linkPlan!.own) : null,
    requestedQuantity: calculation.requestedQuantity,
    evaluation,
    days,
    vacationSliceQuantity,
    vacationLeaveBalanceId,
    shortNotice,
    sick: sickPlan
      ? {
          joinCaseId: sickPlan.joinCaseId,
          extendedQuantity: sickPlan.extended?.quantity ?? null,
          extendedFrom: sickPlan.extended?.from ?? null,
          openCaseVersionId: sickPlan.extended?.openCaseVersionId ?? null,
        }
      : null,
    event,
  };
}
