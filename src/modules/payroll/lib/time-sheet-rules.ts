/**
 * Pay engine: rules for a month's hours. Which days can take hours (a daily
 * or hourly contract covers them), the rate on each day, and the checks on
 * what was typed. Client-safe: pure, so the hours screen and the server use
 * the same rules.
 */
import { HOURS_UNIT_EXAMPLE, HOURS_UNIT_LABEL, fitsHoursUnit, type HoursUnit } from "@/src/modules/payroll/lib/overtime-rules";
import { formatDisplayDate } from "@/src/lib/format";
import { DEFAULT_LONG_DAY_HOURS } from "@/src/modules/payroll/lib/pay-rules";
import type { HoursSegment } from "@/src/modules/payroll/lib/hours-pay";
import { DEFAULT_HOURS_PER_DAY, type PayBasis } from "@/src/modules/payroll/lib/pay-basis";

export type SheetContract = {
  id: string;
  status: string;
  payBasis: PayBasis;
  /** "YYYY-MM-DD" */
  startDate: string;
  /** Last day it earns pay (earlier of end and termination), or null. */
  lastDay: string | null;
  baseSalary: number | null;
  salarySteps: ReadonlyArray<{ from: string; baseSalary: number }>;
  standardHoursPerDay: number | null;
  /** False when the contract pays no overtime. */
  overtimePaid: boolean;
  jobTitle: string;
};

export type SheetDay = { date: string; hours: number };

/** Most hours a day before the screen asks "are you sure?". */
export const LONG_DAY_HOURS = DEFAULT_LONG_DAY_HOURS;

const PAYING = new Set(["ACTIVE", "SUPERSEDED", "EXPIRED", "TERMINATED"]);

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Every day of the month "YYYY-MM". */
export function monthDays(periodKey: string): string[] {
  const [year, month] = periodKey.split("-").map(Number);
  const last = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
  return Array.from({ length: last }, (_, index) => `${periodKey}-${String(index + 1).padStart(2, "0")}`);
}

function rateOn(contract: SheetContract, day: string): number | null {
  if (contract.salarySteps.length === 0) return contract.baseSalary;
  const step = [...contract.salarySteps].filter((entry) => entry.from <= day).sort((a, b) => a.from.localeCompare(b.from)).at(-1);
  return step?.baseSalary ?? null;
}

/** The daily or hourly contract that pays a day, if any. */
export function contractOn(contracts: readonly SheetContract[], day: string): SheetContract | null {
  return (
    contracts.find(
      (contract) =>
        PAYING.has(contract.status) &&
        contract.payBasis !== "SALARIED" &&
        contract.startDate <= day &&
        (contract.lastDay == null || contract.lastDay >= day),
    ) ?? null
  );
}

/**
 * Runs of days in the month paid by the same contract at the same rate, for
 * the pay preview. Days with no known rate are left out (they can't be paid).
 */
export function sheetSegments(contracts: readonly SheetContract[], periodKey: string): HoursSegment[] {
  const segments: HoursSegment[] = [];
  let current: (HoursSegment & { contractId: string }) | null = null;
  for (const day of monthDays(periodKey)) {
    const contract = contractOn(contracts, day);
    const rate = contract ? rateOn(contract, day) : null;
    if (!contract || rate == null || rate <= 0) {
      current = null;
      continue;
    }
    if (current && current.contractId === contract.id && current.rate === rate && nextDay(current.endDate) === day) {
      current.endDate = day;
      continue;
    }
    current = {
      contractId: contract.id,
      startDate: day,
      endDate: day,
      basis: contract.payBasis as HoursSegment["basis"],
      rate,
      hoursPerDay: contract.standardHoursPerDay ?? DEFAULT_HOURS_PER_DAY,
      jobTitle: contract.jobTitle,
      overtimePaid: contract.overtimePaid,
    };
    segments.push(current);
  }
  return segments.map((segment) => {
    const { contractId: _drop, ...rest } = segment as HoursSegment & { contractId: string };
    void _drop;
    return rest;
  });
}

/** Hours a normal day: the contract's, or 8. */
export function normalDayHours(contracts: readonly SheetContract[], day: string): number {
  return contractOn(contracts, day)?.standardHoursPerDay ?? DEFAULT_HOURS_PER_DAY;
}

/**
 * Checks typed hours. Returns the first problem in plain words, or null.
 * `confirmLong` is true once someone has said a long day is right.
 */
export function checkSheetDays(input: {
  periodKey: string;
  days: readonly SheetDay[];
  contracts: readonly SheetContract[];
  confirmLong?: boolean;
  /** Steps hours are counted in (overtime rules): 4 = quarter hours. */
  unitsPerHour?: number;
  /** A day over this many hours asks to be confirmed (Pay rules; 16 by default). */
  longDayHours?: number;
}): string | null {
  const longDay = input.longDayHours ?? LONG_DAY_HOURS;
  const unit = input.unitsPerHour ?? 4;
  const inMonth = new Set(monthDays(input.periodKey));
  const seen = new Set<string>();
  for (const day of input.days) {
    if (!inMonth.has(day.date)) return `${day.date} is not in this month.`;
    if (seen.has(day.date)) return `${formatDisplayDate(day.date)} is entered twice.`;
    seen.add(day.date);
    if (!Number.isFinite(day.hours) || day.hours < 0 || day.hours > 24) {
      return `${formatDisplayDate(day.date)}: hours must be between 0 and 24.`;
    }
    if (!fitsHoursUnit(day.hours, unit)) {
      const name = HOURS_UNIT_LABEL[unit as HoursUnit]?.split(" (")[0]?.toLowerCase() ?? "quarter hours";
      return `${formatDisplayDate(day.date)}: use ${name} (for example ${HOURS_UNIT_EXAMPLE[unit as HoursUnit] ?? "7.25 or 7.5"}).`;
    }
    if (day.hours > 0 && !contractOn(input.contracts, day.date)) {
      return `${formatDisplayDate(day.date)}: no daily or hourly contract covers this day, so hours can't be paid.`;
    }
    if (day.hours > longDay && !input.confirmLong) {
      return `${formatDisplayDate(day.date)} has ${day.hours} hours. Check it and confirm long days to save.`;
    }
  }
  return null;
}

export const TIME_SHEET_STATUS_LABEL = {
  NONE: "Not started",
  DRAFT: "Being entered",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved",
} as const;
