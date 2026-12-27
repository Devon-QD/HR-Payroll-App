import type { NewLeaveRequestData } from "@/src/modules/hr/data/get-new-leave-request-data";
import {
  buildChargeableLeaveDays,
  countWorkingDaysInclusive,
  type ChargeableLeaveDay,
} from "@/src/modules/hr/lib/leave-day-math";
import {
  applyPersonalLeaveSliceToRemainings,
  availablePersonalLeave,
  planPersonalLeaveFromVacation,
} from "@/src/modules/hr/lib/personal-leave-from-vacation";
import { planLinkedLeave, type LeaveBalanceLink, type LinkedLeavePlan } from "@/src/modules/hr/lib/leave-balance-link";

/**
 * What a request for these dates would cost, worked out the one way: the leave
 * form and Who's Out's Plan my leave both call this, and the server checks the
 * same figures again on submit. Client-safe (no Prisma).
 */
export type LeaveForecastData = Pick<
  NewLeaveRequestData,
  "balances" | "holidayDates" | "leaveYearWindows" | "leaveYears" | "vacationBalance" | "personalFromVacation" | "personalFirstMonthsEnd"
>;

export type LeaveYearWindowRow = NewLeaveRequestData["leaveYearWindows"][number];
type Balance = NewLeaveRequestData["balances"][number];

export type LeaveForecast = {
  selectedBalance: Balance | undefined;
  category: string | null;
  isPersonal: boolean;
  /** The leave or contract year the first day falls in. */
  requestYear: LeaveYearWindowRow | null;
  /** Days that come from another leave, for these dates. */
  linkPreview: LinkPreview | null;
  /** That year is later than the balance on show, with its own allowance. */
  requestYearIsLater: boolean;
  availableForDates: string;
  chargeableDays: ChargeableLeaveDay[];
  workingDays: number;
  personalPreview: PersonalPreview | null;
  balanceForecast: { available: number; after: number; shortfall: boolean } | null;
};

type LinkPreview = LinkedLeavePlan & {
  mode: LeaveBalanceLink;
  leaveTypeName: string;
  linkedAvailable: number;
  linkedAfter: number;
  ownAfter: number;
};

type PersonalPreview = {
  plan: ReturnType<typeof planPersonalLeaveFromVacation>;
  sliceApplies: boolean;
  effectiveAvailable: string;
  vacationAvailable: string;
  personalAfter: string;
  vacationAfter: string;
  shortfall: boolean;
};

export function leaveYearWindowFor(
  windows: LeaveYearWindowRow[],
  leaveTypeId: string,
  isoDate: string,
): LeaveYearWindowRow | null {
  return (
    windows.find(
      (window) => window.leaveTypeId === leaveTypeId && window.start <= isoDate && window.end >= isoDate,
    ) ?? null
  );
}

/** The first working day after `isoDate`: not a weekend or a public holiday. */
export function nextWorkday(isoDate: string, holidayDates: readonly string[]): string | null {
  const day = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime())) return null;
  const holidays = new Set(holidayDates);
  for (let tries = 0; tries < 60; tries += 1) {
    day.setUTCDate(day.getUTCDate() + 1);
    const iso = day.toISOString().slice(0, 10);
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6 && !holidays.has(iso)) return iso;
  }
  return null;
}

export function forecastLeave(
  data: LeaveForecastData,
  leaveBalanceId: string,
  startDate: string,
  endDate: string,
): LeaveForecast {
  const selectedBalance = data.balances.find((balance) => balance.id === leaveBalanceId);
  const category = selectedBalance?.leaveTypeCategory ?? null;
  const isPersonal = category === "PERSONAL";

  // The leave year (or contract year) the first day of leave falls in. A later
  // year has its own allowance; it opens when leave is booked in it.
  const requestYear =
    selectedBalance && startDate
      ? leaveYearWindowFor(data.leaveYearWindows, selectedBalance.leaveTypeId, startDate)
      : null;
  const requestYearIsLater =
    requestYear != null &&
    selectedBalance != null &&
    requestYear.start !== selectedBalance.cycleStart.slice(0, 10);
  const availableForDates =
    requestYearIsLater && requestYear ? requestYear.available : (selectedBalance?.availableBalance ?? "0");

  const weekends = selectedBalance?.leaveTypeChargesWeekendBetween ?? null;
  const everyDay = selectedBalance?.countsCalendarDays ?? false;
  const chargeableDays = buildChargeableLeaveDays(startDate, endDate, data.holidayDates, category, weekends, everyDay);
  const workingDays = countWorkingDaysInclusive(startDate, endDate, data.holidayDates, category, weekends, everyDay);

  let personalPreview: PersonalPreview | null = null;
  if (isPersonal && selectedBalance && startDate && endDate) {
    const leaveYears = data.leaveYears.map((year) => ({
      periodStart: new Date(year.periodStart),
      periodEnd: year.periodEnd ? new Date(year.periodEnd) : null,
      personalDays: year.personalDays,
    }));
    const plan = planPersonalLeaveFromVacation({
      leaveTypeCategory: "PERSONAL",
      requestedQuantity: String(workingDays),
      chargeableDays: chargeableDays.map((day) => ({
        leaveDate: new Date(`${day.date}T00:00:00.000Z`),
        quantity: String(day.quantity),
      })),
      leaveYears,
      mode: data.personalFromVacation,
      firstMonthsEnd: data.personalFirstMonthsEnd ? new Date(`${data.personalFirstMonthsEnd}T00:00:00.000Z`) : null,
    });
    const vacationLaterYear =
      requestYearIsLater && data.vacationBalance
        ? leaveYearWindowFor(data.leaveYearWindows, data.vacationBalance.leaveTypeId, startDate)
        : null;
    const vacationAvailable =
      vacationLaterYear?.available ??
      data.vacationBalance?.availableBalance ??
      data.balances.find((b) => b.leaveTypeCategory === "VACATION")?.availableBalance ??
      "0";
    const sliceApplies = plan.vacationSliceQuantity != null;
    const effectiveAvailable = availablePersonalLeave({
      personalRemaining: availableForDates,
      vacationRemaining: vacationAvailable,
      sliceApplies,
    });
    const remainings = applyPersonalLeaveSliceToRemainings({
      personalRemaining: availableForDates,
      vacationRemaining: vacationAvailable,
      personalDeduction: plan.personalDeduction,
      vacationSliceQuantity: plan.vacationSliceQuantity,
    });
    personalPreview = {
      plan,
      sliceApplies,
      effectiveAvailable,
      vacationAvailable,
      personalAfter: remainings.personalRemaining,
      vacationAfter: remainings.vacationRemaining,
      shortfall:
        Number(plan.personalDeduction) > Number(effectiveAvailable) ||
        (plan.vacationSliceQuantity != null && Number(plan.vacationSliceQuantity) > Number(vacationAvailable)),
    };
  }

  let linkPreview: LinkPreview | null = null;
  const link = selectedBalance?.link ?? null;
  if (selectedBalance && link && startDate && endDate && endDate >= startDate) {
    const year = leaveYearWindowFor(data.leaveYearWindows, link.leaveTypeId, startDate);
    const linkedAvailable = Number(year && year.start !== link.cycleStart ? year.available : link.available);
    const ownAvailable = Number(availableForDates);
    const plan = planLinkedLeave({ link: link.mode, days: workingDays, ownAvailable, ownMayGoBelowZero: selectedBalance.allowsNegativeBalance, linkedAvailable });
    linkPreview = { ...plan, mode: link.mode, leaveTypeName: link.leaveTypeName, linkedAvailable, linkedAfter: linkedAvailable - plan.linked, ownAfter: ownAvailable - plan.own };
  }

  let balanceForecast: LeaveForecast["balanceForecast"] = null;
  // Leave without a balance has nothing to run down.
  if (linkPreview) {
    // What can be taken in all, and what is left of it after.
    const own = Number(availableForDates);
    const available = linkPreview.mode === "SHARED" ? linkPreview.linkedAvailable : linkPreview.mode === "ALSO_FROM" ? Math.min(own, linkPreview.linkedAvailable) : Math.max(0, own) + linkPreview.linkedAvailable;
    balanceForecast = { available, after: available - workingDays, shortfall: linkPreview.shortfall != null };
  } else if (selectedBalance?.requiresBalance && startDate && endDate && endDate >= startDate) {
    if (isPersonal && personalPreview) {
      balanceForecast = {
        available: Number(personalPreview.effectiveAvailable),
        after: Number(personalPreview.personalAfter),
        shortfall: personalPreview.shortfall,
      };
    } else {
      const available = Number(availableForDates);
      if (Number.isFinite(available)) {
        const after = available - workingDays;
        balanceForecast = { available, after, shortfall: after < 0 && !selectedBalance.allowsNegativeBalance };
      }
    }
  }

  return {
    selectedBalance,
    category,
    isPersonal,
    requestYear,
    requestYearIsLater,
    availableForDates,
    chargeableDays,
    workingDays,
    personalPreview,
    linkPreview,
    balanceForecast,
  };
}
