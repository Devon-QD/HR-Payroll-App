/**
 * Leave year: how leave cycles (EmployeeLeaveBalance.cycleStart/cycleEnd) are
 * cut. Organisation-wide DomainSetting `leave.year`, optionally overridden per
 * leave type (LeaveType.leaveYearBasis). Client-safe (no Prisma).
 *
 * - CONTRACT_PERIOD (default): fixed-term contracts keep one cycle for the
 *   whole contract (unchanged behaviour). Open-ended contracts have no end,
 *   so they roll yearly from the contract start date.
 * - CALENDAR_YEAR: 1 January to 31 December.
 * - ANNIVERSARY: yearly from the employee's hire date.
 * - CONTRACT_YEAR: yearly from the contract start date, inside the contract
 *   (a 3-year contract has three contract years). At the contract end any
 *   unused leave is lost; it never carries into another contract.
 *
 * Every cycle is clipped to the contract (it never starts before the contract
 * starts or ends after it ends).
 */

import { inclusiveContractMonths, monthsWorked } from "@/src/modules/payroll/lib/calculate-gratuity";

export const LEAVE_YEAR_SETTING_CODE = "leave.year";

export const LEAVE_YEAR_BASES = [
  "CONTRACT_PERIOD",
  "CALENDAR_YEAR",
  "ANNIVERSARY",
  "CONTRACT_YEAR",
] as const;

export type LeaveYearBasis = (typeof LEAVE_YEAR_BASES)[number];

export const DEFAULT_LEAVE_YEAR_BASIS: LeaveYearBasis = "CONTRACT_PERIOD";

export const LEAVE_YEAR_BASIS_LABELS: Record<LeaveYearBasis, string> = {
  CONTRACT_PERIOD: "Contract period",
  CALENDAR_YEAR: "Calendar year (1 January to 31 December)",
  ANNIVERSARY: "Employee's anniversary (from hire date)",
  CONTRACT_YEAR: "Contract year (each anniversary of the contract start)",
};

export const LEAVE_YEAR_BASIS_HINTS: Record<LeaveYearBasis, string> = {
  CONTRACT_PERIOD:
    "Fixed-term staff get one leave cycle for the whole contract. Permanent staff (no end date) get a new leave year on each anniversary of their contract start.",
  CALENDAR_YEAR:
    "Everyone's leave year runs 1 January to 31 December. Someone who starts mid-year gets a part year first.",
  ANNIVERSARY:
    "Each person's leave year starts on the anniversary of their hire date.",
  CONTRACT_YEAR:
    "Each contract year has its own allowance. A 3-year contract has three contract years; the last one may be a part year. What carries into the next contract year follows each leave type's year-end settings, and anything unused when the contract ends is lost.",
};

export function isLeaveYearBasis(value: unknown): value is LeaveYearBasis {
  return (
    typeof value === "string" &&
    (LEAVE_YEAR_BASES as readonly string[]).includes(value)
  );
}

/** How the months of a part leave year are counted when it is pro-rated. */
export const LEAVE_PART_MONTHS = ["WHOLE_MONTH", "BY_DAYS"] as const;
export type LeavePartMonths = (typeof LEAVE_PART_MONTHS)[number];

export const LEAVE_PART_MONTHS_LABELS: Record<LeavePartMonths, string> = {
  WHOLE_MONTH: "A part month counts as a whole month",
  BY_DAYS: "A part month counts by its days",
};

export const LEAVE_PART_MONTHS_HINTS: Record<LeavePartMonths, string> = {
  WHOLE_MONTH: "Joining on 20 March with 15 days a year: March to December is 10 months, 12.5 days.",
  BY_DAYS: "Joining on 20 March with 15 days a year: about 9.4 months, 11.73 days.",
};

/** How months of service are counted for leave rules that step up with service. */
export const LEAVE_SERVICE_MONTHS = ["COMPLETED", "STARTED"] as const;
export type LeaveServiceMonths = (typeof LEAVE_SERVICE_MONTHS)[number];

export const LEAVE_SERVICE_MONTHS_LABELS: Record<LeaveServiceMonths, string> = {
  COMPLETED: "Completed months only",
  STARTED: "A month that has started counts",
};

export const LEAVE_SERVICE_MONTHS_HINTS: Record<LeaveServiceMonths, string> = {
  COMPLETED: "Hired 10 January, the leave year starts 1 January a year later: 11 months.",
  STARTED: "Hired 10 January, the leave year starts 1 January a year later: 12 months.",
};

/** Where a person's service starts, for leave rules that look at service. */
export const LEAVE_SERVICE_FROM = ["HIRE_DATE", "UNBROKEN", "CONTRACT"] as const;
export type LeaveServiceFrom = (typeof LEAVE_SERVICE_FROM)[number];

export const LEAVE_SERVICE_FROM_LABELS: Record<LeaveServiceFrom, string> = {
  HIRE_DATE: "From the hire date",
  UNBROKEN: "Across contracts that follow each other",
  CONTRACT: "From the start of each contract",
};

export const LEAVE_SERVICE_FROM_HINTS: Record<LeaveServiceFrom, string> = {
  HIRE_DATE: "Every month since the hire date on the person's record counts, whatever contracts they held.",
  UNBROKEN: "Service goes back through the contracts on file until a break longer than the one below. After that it starts again.",
  CONTRACT: "A renewal starts service again. An amendment or an extension is part of the contract it changes.",
};

/** The longest break HR can choose, in days. */
export const LEAVE_SERVICE_BREAK_LIMIT = 366;

/** The leave counting choices kept with the leave year. */
export type LeaveCounting = {
  partMonths: LeavePartMonths;
  serviceMonths: LeaveServiceMonths;
  serviceFrom: LeaveServiceFrom;
  /**
   * Days between two contracts that still make the second a renewal. A longer
   * break is a new period of employment.
   */
  serviceBreakDays: number;
};

export const DEFAULT_LEAVE_COUNTING: LeaveCounting = {
  partMonths: "WHOLE_MONTH",
  serviceMonths: "COMPLETED",
  serviceFrom: "HIRE_DATE",
  serviceBreakDays: 0,
};

export type LeaveYearSettings = { basis: LeaveYearBasis } & LeaveCounting;

export const isServiceBreak = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= LEAVE_SERVICE_BREAK_LIMIT;

/** A missing or unreadable setting means today's behaviour (contract period). */
export function parseLeaveYearSettings(value: unknown): LeaveYearSettings {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as { basis?: unknown; partMonths?: unknown; serviceMonths?: unknown; serviceFrom?: unknown; serviceBreakDays?: unknown })
      : {};
  return {
    basis: isLeaveYearBasis(raw.basis) ? raw.basis : DEFAULT_LEAVE_YEAR_BASIS,
    partMonths: (LEAVE_PART_MONTHS as readonly unknown[]).includes(raw.partMonths)
      ? (raw.partMonths as LeavePartMonths)
      : DEFAULT_LEAVE_COUNTING.partMonths,
    serviceMonths: (LEAVE_SERVICE_MONTHS as readonly unknown[]).includes(raw.serviceMonths)
      ? (raw.serviceMonths as LeaveServiceMonths)
      : DEFAULT_LEAVE_COUNTING.serviceMonths,
    serviceFrom: (LEAVE_SERVICE_FROM as readonly unknown[]).includes(raw.serviceFrom)
      ? (raw.serviceFrom as LeaveServiceFrom)
      : DEFAULT_LEAVE_COUNTING.serviceFrom,
    serviceBreakDays: isServiceBreak(raw.serviceBreakDays) ? raw.serviceBreakDays : DEFAULT_LEAVE_COUNTING.serviceBreakDays,
  };
}

/** Months in a part leave year, counted the organisation's way. */
export function partYearMonths(start: Date, end: Date, partMonths: LeavePartMonths = "WHOLE_MONTH"): number {
  return partMonths === "BY_DAYS" ? monthsWorked(start, end) : inclusiveContractMonths(start, end);
}

/** Per-leave-type override wins; null/undefined uses the organisation setting. */
export function resolveLeaveYearBasis(
  organizationBasis: LeaveYearBasis,
  leaveTypeBasis: string | null | undefined,
): LeaveYearBasis {
  return isLeaveYearBasis(leaveTypeBasis) ? leaveTypeBasis : organizationBasis;
}

export type LeaveCycleWindow = {
  /** First day of the cycle (UTC midnight). */
  start: Date;
  /** Last day of the cycle, inclusive (UTC midnight). */
  end: Date;
  /** The full leave year this cycle sits in (before clipping to the contract). */
  yearStart: Date;
  yearEnd: Date;
  /** Cycle starts after its leave year starts (joined mid-year). */
  partialStart: boolean;
  /** Cycle ends before its leave year ends (contract ends mid-year). */
  partialEnd: boolean;
};

export function utcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

export function addUtcDays(value: Date, days: number): Date {
  const next = utcDay(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * The anchor's month/day in `year`. A 29 February anchor falls on
 * 28 February in non-leap years.
 */
export function anniversaryInYear(anchor: Date, year: number): Date {
  const month = anchor.getUTCMonth();
  const day = Math.min(anchor.getUTCDate(), daysInMonth(year, month));
  return new Date(Date.UTC(year, month, day));
}

/** The leave year (unclipped) that contains `date`. */
export function leaveYearContaining(input: {
  basis: "CALENDAR_YEAR" | "ANNIVERSARY";
  date: Date;
  /** Anniversary anchor (hire date). Ignored for calendar years. */
  anchor?: Date | null;
}): { start: Date; end: Date } {
  const date = utcDay(input.date);
  const year = date.getUTCFullYear();

  if (input.basis === "CALENDAR_YEAR" || !input.anchor) {
    if (input.basis === "ANNIVERSARY" && !input.anchor) {
      throw new Error("An anniversary leave year needs a start date.");
    }
    return {
      start: new Date(Date.UTC(year, 0, 1)),
      end: new Date(Date.UTC(year, 11, 31)),
    };
  }

  const anchor = utcDay(input.anchor);
  let start = anniversaryInYear(anchor, year);
  if (start.getTime() > date.getTime()) {
    start = anniversaryInYear(anchor, year - 1);
  }
  const nextStart = anniversaryInYear(anchor, start.getUTCFullYear() + 1);
  return { start, end: addUtcDays(nextStart, -1) };
}

/**
 * Carry-over stays in the contract: at the end of the last contract year
 * unused leave is lost, unless the leave type carries into a renewal
 * (contract-renewal.ts decides whether the next contract is one).
 */
export function leaveIsLostAtContractEnd(
  basis: string | null | undefined,
): boolean {
  return basis === "CONTRACT_YEAR";
}

/** 1-based contract year of a cycle starting on `cycleStart`. */
export function contractYearIndex(contractStart: Date, cycleStart: Date): number {
  const start = utcDay(contractStart);
  const day = utcDay(cycleStart);
  let index = 1;
  while (index < 500) {
    const next = anniversaryInYear(start, start.getUTCFullYear() + index);
    if (next.getTime() > day.getTime()) {
      return index;
    }
    index += 1;
  }
  return index;
}

/** True when the contract needs more than one leave cycle (rolling years). */
export function usesRollingLeaveCycles(
  basis: LeaveYearBasis,
  contractEnd: Date | null | undefined,
): boolean {
  return basis !== "CONTRACT_PERIOD" || !contractEnd;
}

/**
 * Leave cycles for one contract, in order, from the contract start up to and
 * including the cycle that contains `through` (or the whole contract when it
 * ends first). The first cycle is always included, even for a contract that
 * starts after `through`.
 */
export function planLeaveCycles(input: {
  basis: LeaveYearBasis;
  contractStart: Date;
  contractEnd: Date | null | undefined;
  /** Employee hire date; anniversary anchor. Falls back to contract start. */
  hireDate?: Date | null;
  through: Date;
  /** Safety stop for very old contracts. */
  maxCycles?: number;
}): LeaveCycleWindow[] {
  const contractStart = utcDay(input.contractStart);
  const contractEnd = input.contractEnd ? utcDay(input.contractEnd) : null;
  const through = utcDay(input.through);
  const maxCycles = input.maxCycles ?? 200;

  if (contractEnd && contractEnd.getTime() < contractStart.getTime()) {
    throw new Error("Contract end date cannot be before its start date.");
  }

  if (input.basis === "CONTRACT_PERIOD" && contractEnd) {
    return [
      {
        start: contractStart,
        end: contractEnd,
        yearStart: contractStart,
        yearEnd: contractEnd,
        partialStart: false,
        partialEnd: false,
      },
    ];
  }

  const yearBasis: "CALENDAR_YEAR" | "ANNIVERSARY" =
    input.basis === "CALENDAR_YEAR" ? "CALENDAR_YEAR" : "ANNIVERSARY";
  // Open-ended "contract period" and contract years roll from the contract start.
  const anchor =
    input.basis === "ANNIVERSARY"
      ? utcDay(input.hireDate ?? input.contractStart)
      : contractStart;

  const cycles: LeaveCycleWindow[] = [];
  let cursor = contractStart;

  while (cycles.length < maxCycles) {
    const year = leaveYearContaining({ basis: yearBasis, date: cursor, anchor });
    const start = cursor;
    const end =
      contractEnd && contractEnd.getTime() < year.end.getTime()
        ? contractEnd
        : year.end;

    cycles.push({
      start,
      end,
      yearStart: year.start,
      yearEnd: year.end,
      partialStart: start.getTime() > year.start.getTime(),
      partialEnd: end.getTime() < year.end.getTime(),
    });

    if (contractEnd && end.getTime() >= contractEnd.getTime()) {
      break;
    }
    if (end.getTime() >= through.getTime()) {
      break;
    }
    cursor = addUtcDays(end, 1);
  }

  return cycles;
}

function roundLeaveDays(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Entitlement granted up front for one cycle. A full leave year gets the
 * annual entitlement; a part year is pro-rated by months (a part month counts
 * as a month, as for contract-period entitlement) when the rule says so:
 * `prorateFirstYear` for joining mid-year, `prorateFinalYear` for a contract
 * that ends mid-year.
 */
export function cycleEntitlementDays(input: {
  annualEntitlement: number | string;
  cycle: Pick<LeaveCycleWindow, "start" | "end" | "partialStart" | "partialEnd">;
  prorateFirstYear: boolean;
  prorateFinalYear: boolean;
  partMonths?: LeavePartMonths;
}): number {
  const annual = Number(input.annualEntitlement);
  if (!Number.isFinite(annual) || annual < 0) {
    throw new Error(
      "Annual leave entitlement must be a valid non-negative number.",
    );
  }

  const prorate =
    (input.cycle.partialStart && input.prorateFirstYear) ||
    (input.cycle.partialEnd && input.prorateFinalYear);

  if (!prorate) {
    return roundLeaveDays(annual);
  }

  const months = Math.min(
    12,
    partYearMonths(input.cycle.start, input.cycle.end, input.partMonths),
  );
  return roundLeaveDays((annual * months) / 12);
}

/** The cycle that contains `date`, if any. */
export function cycleContaining<T extends { start: Date; end: Date }>(
  cycles: T[],
  date: Date,
): T | null {
  const day = utcDay(date).getTime();
  return (
    cycles.find(
      (cycle) =>
        utcDay(cycle.start).getTime() <= day &&
        utcDay(cycle.end).getTime() >= day,
    ) ?? null
  );
}

export type YearEndLossPreview = {
  /** Day the cycle ends; loss applies the day after. */
  cycleEnd: Date;
  available: number;
  /** Days that will move into the next leave year. */
  carried: number;
  /** Days lost when the leave year ends. */
  lost: number;
  /** Carried days must be used within this many days of the new year. */
  carryExpiryDays: number | null;
  /** Last day carried days can be used (null when they do not expire). */
  carryUseBy: Date | null;
};

/**
 * What happens to the unused balance at the end of this cycle, using the same
 * rules as the carry-forward job (see planCarryForward). `hasNextCycle` is
 * false when the contract ends with this cycle: nothing can be carried.
 */
export function previewYearEndLoss(input: {
  cycleEnd: Date;
  availableBalance: number | string;
  carryForwardAllowed: boolean;
  carryForwardLimit: number | string | null | undefined;
  carryForwardExpiryDays: number | null | undefined;
  hasNextCycle: boolean;
}): YearEndLossPreview {
  const available = Math.max(0, Number(input.availableBalance) || 0);
  let carried = 0;

  if (input.hasNextCycle && input.carryForwardAllowed) {
    const limit =
      input.carryForwardLimit == null ||
      String(input.carryForwardLimit).trim() === ""
        ? null
        : Number(input.carryForwardLimit);
    carried =
      limit == null || !Number.isFinite(limit)
        ? available
        : Math.min(available, Math.max(0, limit));
  }

  carried = roundLeaveDays(carried);
  const lost = roundLeaveDays(available - carried);
  const cycleEnd = utcDay(input.cycleEnd);
  const expiryDays =
    carried > 0 &&
    input.carryForwardExpiryDays != null &&
    input.carryForwardExpiryDays > 0
      ? input.carryForwardExpiryDays
      : null;

  return {
    cycleEnd,
    available: roundLeaveDays(available),
    carried,
    lost,
    carryExpiryDays: expiryDays,
    // isCarryForwardExpired: expired once asOf >= newCycleStart + expiryDays,
    // so the last usable day is cycleEnd + expiryDays.
    carryUseBy:
      expiryDays == null ? null : addUtcDays(cycleEnd, expiryDays),
  };
}
