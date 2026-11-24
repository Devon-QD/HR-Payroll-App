import { roundToCents } from "@/src/modules/payroll/lib/money";
import type { PayslipContractPeriodBreakdown } from "@/src/modules/payroll/lib/payslip-contract-periods";
import type { NisCoverageSegmentResult } from "@/src/modules/payroll/lib/nis-coverage-segments";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import type { PayRunPaysheetRow } from "@/src/modules/payroll/data/get-pay-run-paysheet";
import { listMondaysInRange } from "@/src/modules/payroll/lib/contribution-weeks";

/** Matches paysheet XLSX Wk 1..N columns. */
export const NIS_WEEK_SLOT_COUNT = 5;

export type NisPeriodExportSeed = {
  classLabel: string;
  weeksInPeriod: number;
  employeeWeekly: number;
  employerWeekly: number;
};

export type NisPeriodExportRow = NisPeriodExportSeed & {
  employeeNumber: string;
  employeeName: string;
  periodLabel: string | null;
  jobTitle: string | null;
  /**
   * Which month week columns (Wk 1..MAX) this row should fill. Index 0 = Wk 1.
   * When null, the sheet falls back to filling weeks 1..weeksInPeriod sequentially.
   */
  activeWeekSlots: boolean[] | null;
};

function formatPeriodCoverageNote(
  period: PayslipContractPeriodBreakdown,
): string {
  const start = new Date(`${period.startDate}T12:00:00.000Z`);
  const end = new Date(`${period.endDate}T12:00:00.000Z`);
  const sameMonth =
    start.getUTCFullYear() === end.getUTCFullYear() &&
    start.getUTCMonth() === end.getUTCMonth();

  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  const monthYear = end.toLocaleString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  let range: string;
  if (sameMonth && startDay === endDay) {
    range = `${startDay} ${monthYear}`;
  } else if (sameMonth) {
    range = `${startDay}–${endDay} ${monthYear}`;
  } else {
    const startLabel = start.toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    const endLabel = end.toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
    range = `${startLabel} – ${endLabel}`;
  }

  return `${range} · ${period.days}/${period.periodDays} days`;
}

/**
 * Allocate a month total across period rows by taxable weight. Remainder sticks
 * to the last row so cents still balance.
 */
export function allocateByTaxableWeight(
  periods: PayslipContractPeriodBreakdown[],
  total: number,
): number[] {
  if (periods.length === 0) {
    return [];
  }

  const amount = roundToCents(total);
  if (periods.length === 1) {
    return [amount];
  }

  const totalTaxable = roundToCents(
    periods.reduce((sum, period) => sum + period.taxableEarnings, 0),
  );
  if (totalTaxable <= 0) {
    const zeros = periods.map(() => 0);
    zeros[zeros.length - 1] = amount;
    return zeros;
  }

  let remaining = amount;
  return periods.map((period, index) => {
    const isLast = index === periods.length - 1;
    if (isLast) {
      return remaining;
    }
    const share = roundToCents(amount * (period.taxableEarnings / totalTaxable));
    remaining = roundToCents(remaining - share);
    return share;
  });
}

function dayIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function emptyWeekSlots(): boolean[] {
  return Array.from({ length: NIS_WEEK_SLOT_COUNT }, () => false);
}

function sequentialWeekSlots(weeksInPeriod: number): boolean[] {
  const slots = emptyWeekSlots();
  const weeks = Math.max(
    0,
    Math.min(NIS_WEEK_SLOT_COUNT, Math.round(weeksInPeriod)),
  );
  for (let index = 0; index < weeks; index += 1) {
    slots[index] = true;
  }
  return slots;
}

/**
 * Map each Monday of the pay period to the contract segment that covers that
 * day. Returns one active-week slot mask per contract period (Wk 1 = first
 * Monday of the month). Mondays in unpaid gaps are left unassigned.
 */
export function mapContractPeriodsToNisWeekSlots(input: {
  periods: PayslipContractPeriodBreakdown[];
  periodStart: string;
  periodEnd: string;
  maxWeeks?: number;
}): boolean[][] {
  const maxWeeks = input.maxWeeks ?? NIS_WEEK_SLOT_COUNT;
  const mondays = listMondaysInRange(input.periodStart, input.periodEnd).slice(
    0,
    maxWeeks,
  );

  return input.periods.map((period) => {
    const slots = Array.from({ length: maxWeeks }, () => false);
    for (let index = 0; index < mondays.length; index += 1) {
      const mondayIso = dayIso(mondays[index]!);
      if (mondayIso >= period.startDate && mondayIso <= period.endDate) {
        slots[index] = true;
      }
    }
    return slots;
  });
}

function countActiveSlots(slots: boolean[]): number {
  return slots.reduce((sum, active) => sum + (active ? 1 : 0), 0);
}

/**
 * Health on a contract-period row is the standard weekly rate times Mondays
 * worked in that period. Falls back to the stored split when that total does
 * not match the payslip.
 */
function healthAmountsForPeriods(
  periods: PayslipContractPeriodBreakdown[],
  snapshot: unknown,
  slipHealth: number,
): number[] {
  const health = parsePayslipSnapshot(snapshot)?.payslip.health;
  if (!health || health.exempt || !(health.weeklyAmount > 0)) {
    return periods.map((period) => period.allocatedHealth);
  }

  const byWeeks = periods.map((period) =>
    roundToCents(health.weeklyAmount * (period.nisWeeksInPeriod ?? 0)),
  );
  const sum = roundToCents(byWeeks.reduce((total, amount) => total + amount, 0));
  if (sum !== roundToCents(slipHealth)) {
    return periods.map((period) => period.allocatedHealth);
  }
  return byWeeks;
}

function readContractPeriods(
  snapshot: unknown,
): PayslipContractPeriodBreakdown[] {
  const parsed = parsePayslipSnapshot(snapshot);
  const periods = parsed?.payslip.contractPeriods;
  if (!Array.isArray(periods) || periods.length === 0) {
    return [];
  }
  return periods;
}

function readNisSegmentContributions(
  snapshot: unknown,
): NisCoverageSegmentResult[] {
  const parsed = parsePayslipSnapshot(snapshot);
  const rows = parsed?.payslip.nisSegmentContributions;
  if (!Array.isArray(rows) || rows.length === 0) {
    return [];
  }
  return rows;
}

function matchNisSegment(
  period: PayslipContractPeriodBreakdown,
  index: number,
  segments: NisCoverageSegmentResult[],
): NisCoverageSegmentResult | null {
  if (segments.length === 0) {
    return null;
  }
  const byDates = segments.find(
    (segment) =>
      segment.startDate === period.startDate &&
      segment.endDate === period.endDate,
  );
  if (byDates) {
    return byDates;
  }
  return segments[index] ?? null;
}

function segmentEmployerMonthly(segment: NisCoverageSegmentResult): number {
  if (segment.contribution.category === "CLASS_Z") {
    return segment.contribution.classZEmployerMonthly;
  }
  return segment.contribution.employerMonthly;
}

function segmentEmployerWeekly(segment: NisCoverageSegmentResult): number {
  if (segment.contribution.category === "CLASS_Z") {
    return segment.contribution.classZEmployerWeekly;
  }
  return segment.contribution.employerWeekly;
}

function periodHasStampedNis(period: PayslipContractPeriodBreakdown): boolean {
  return (
    (typeof period.nisWeeksInPeriod === "number" &&
      period.nisWeeksInPeriod > 0) ||
    (typeof period.nisEmployeeWeekly === "number" &&
      period.nisEmployeeWeekly > 0) ||
    (typeof period.nisEmployerWeekly === "number" &&
      period.nisEmployerWeekly > 0) ||
    period.nisClassCode != null
  );
}

/**
 * Expand a single employee paysheet row into one row per contract period when
 * the frozen snapshot has multiple segments. Totals across expanded rows match
 * the original employee slip.
 */
export function expandPaysheetRowByContractPeriods(
  row: PayRunPaysheetRow,
  snapshot: unknown,
): PayRunPaysheetRow[] {
  const periods = readContractPeriods(snapshot);
  if (periods.length <= 1) {
    return [row];
  }

  const nisSegments = readNisSegmentContributions(snapshot);
  const matchedSegments = periods.map((period, index) =>
    matchNisSegment(period, index, nisSegments),
  );
  const useSegmentNis = matchedSegments.every((segment) => segment != null);

  const hasStampedEmployer = periods.every(
    (period) =>
      typeof period.allocatedNisEmployer === "number" &&
      (periodHasStampedNis(period) || period.allocatedNisEmployer === 0),
  );

  const employerShares = useSegmentNis
    ? matchedSegments.map((segment) => segmentEmployerMonthly(segment!))
    : hasStampedEmployer
      ? periods.map((period) => period.allocatedNisEmployer)
      : allocateByTaxableWeight(periods, row.nisEmployer);

  const healthAmounts = healthAmountsForPeriods(
    periods,
    snapshot,
    row.healthSurcharge,
  );

  return periods.map((period, index) => {
    const isLast = index === periods.length - 1;
    const paye = period.allocatedPaye;
    const nisEmployee = useSegmentNis
      ? matchedSegments[index]!.contribution.employeeMonthly
      : period.allocatedNisEmployee;
    const healthSurcharge = healthAmounts[index] ?? period.allocatedHealth;
    const nisEmployer = employerShares[index] ?? 0;
    const otherDeductions = isLast ? row.otherDeductions : 0;
    const statutoryTotal = roundToCents(paye + nisEmployee + healthSurcharge);

    // Last row absorbs residual net so expanded rows still sum to the slip.
    let netPay: number;
    if (isLast) {
      const priorNet = periods.slice(0, -1).reduce((sum, earlier, earlierIndex) => {
        const earlierNis = useSegmentNis
          ? matchedSegments[earlierIndex]!.contribution.employeeMonthly
          : earlier.allocatedNisEmployee;
        const earlierStatutory = roundToCents(
          earlier.allocatedPaye +
            earlierNis +
            (healthAmounts[earlierIndex] ?? earlier.allocatedHealth),
        );
        return roundToCents(sum + earlier.grossPay - earlierStatutory);
      }, 0);
      netPay = roundToCents(row.netPay - priorNet);
    } else {
      netPay = roundToCents(period.grossPay - statutoryTotal);
    }

    const totalDeductions = roundToCents(period.grossPay - netPay);

    return {
      ...row,
      jobTitle: period.jobTitle || row.jobTitle,
      coverageNote: formatPeriodCoverageNote(period),
      baseSalary: period.baseSalary,
      allowancesTotal: period.allowancesTotal,
      grossPay: period.grossPay,
      paye,
      nisEmployee,
      healthSurcharge,
      otherDeductions,
      totalDeductions,
      netPay,
      nisEmployer,
      nisPayment: roundToCents(nisEmployee + nisEmployer),
    };
  });
}

/**
 * Expand NIS contribution export rows by contract period, assigning each month
 * Monday (week column) only to the segment that covers that day.
 */
export function expandNisRowsByContractPeriods(input: {
  employeeNumber: string;
  employeeName: string;
  snapshot: unknown;
  weekly: NisPeriodExportSeed;
  periodStart: string;
  periodEnd: string;
}): NisPeriodExportRow[] {
  const periods = readContractPeriods(input.snapshot);
  const sequentialSlots = sequentialWeekSlots(input.weekly.weeksInPeriod);

  const base: NisPeriodExportRow = {
    employeeNumber: input.employeeNumber,
    employeeName: input.employeeName,
    ...input.weekly,
    periodLabel: null,
    jobTitle: null,
    activeWeekSlots: sequentialSlots,
  };

  const nisSegments = readNisSegmentContributions(input.snapshot);

  if (periods.length <= 1) {
    if (periods.length === 1) {
      const period = periods[0]!;
      const segment = matchNisSegment(period, 0, nisSegments);
      const hasStampedWeekly = periodHasStampedNis(period);
      return [
        {
          ...base,
          classLabel: segment
            ? (segment.contribution.classCode ?? base.classLabel)
            : hasStampedWeekly
              ? (period.nisClassCode ?? base.classLabel)
              : base.classLabel,
          employeeWeekly: segment
            ? segment.contribution.employeeWeekly
            : hasStampedWeekly
              ? period.nisEmployeeWeekly
              : base.employeeWeekly,
          employerWeekly: segment
            ? segmentEmployerWeekly(segment)
            : hasStampedWeekly
              ? period.nisEmployerWeekly
              : base.employerWeekly,
          periodLabel: formatPeriodCoverageNote(period),
          jobTitle: period.jobTitle || null,
        },
      ];
    }
    return [base];
  }

  const slotMasks = mapContractPeriodsToNisWeekSlots({
    periods,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
  });

  return periods.map((period, index) => {
    const activeWeekSlots = slotMasks[index] ?? emptyWeekSlots();
    const weeksInPeriod = countActiveSlots(activeWeekSlots);
    const segment = matchNisSegment(period, index, nisSegments);

    if (segment) {
      return {
        employeeNumber: input.employeeNumber,
        employeeName: input.employeeName,
        classLabel: segment.contribution.classCode ?? input.weekly.classLabel,
        weeksInPeriod,
        employeeWeekly: segment.contribution.employeeWeekly,
        employerWeekly: segmentEmployerWeekly(segment),
        periodLabel: formatPeriodCoverageNote(period),
        jobTitle: period.jobTitle || null,
        activeWeekSlots,
      };
    }

    const hasStampedWeekly = periodHasStampedNis(period);

    return {
      employeeNumber: input.employeeNumber,
      employeeName: input.employeeName,
      classLabel: hasStampedWeekly
        ? (period.nisClassCode ?? input.weekly.classLabel)
        : input.weekly.classLabel,
      weeksInPeriod,
      employeeWeekly: hasStampedWeekly
        ? period.nisEmployeeWeekly
        : input.weekly.employeeWeekly,
      employerWeekly: hasStampedWeekly
        ? period.nisEmployerWeekly
        : input.weekly.employerWeekly,
      periodLabel: formatPeriodCoverageNote(period),
      jobTitle: period.jobTitle || null,
      activeWeekSlots,
    };
  });
}
