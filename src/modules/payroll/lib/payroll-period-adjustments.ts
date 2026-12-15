type DateLike = Date | string | null | undefined;
import { fromCents, roundToCents, toCents } from "@/src/modules/payroll/lib/money";
import { partMonthShares, type PartMonthMethod } from "@/src/modules/payroll/lib/pay-rules";

function toUtcNoon(value: DateLike): Date | null {
  if (!value) {
    return null;
  }
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12),
  );
}

function inclusiveCalendarDays(start: Date, end: Date): number {
  const msPerDay = 86_400_000;
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / msPerDay) + 1);
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + days,
      12,
    ),
  );
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function calculateCalendarOverlapDays(input: {
  periodStart: Date;
  periodEnd: Date;
  startDate?: DateLike;
  endDate?: DateLike;
}): number {
  const periodStart = toUtcNoon(input.periodStart);
  const periodEnd = toUtcNoon(input.periodEnd);

  if (!periodStart || !periodEnd || periodStart.getTime() > periodEnd.getTime()) {
    return 0;
  }

  const startDate = toUtcNoon(input.startDate);
  const endDate = toUtcNoon(input.endDate);
  const effectiveStart =
    startDate && startDate.getTime() > periodStart.getTime()
      ? startDate
      : periodStart;
  const effectiveEnd =
    endDate && endDate.getTime() < periodEnd.getTime() ? endDate : periodEnd;

  if (effectiveStart.getTime() > effectiveEnd.getTime()) {
    return 0;
  }

  return inclusiveCalendarDays(effectiveStart, effectiveEnd);
}

export function calculateCalendarProration(input: {
  periodStart: Date;
  periodEnd: Date;
  employeeHireDate?: DateLike;
  employeeTerminationDate?: DateLike;
  contractStartDate?: DateLike;
  contractEndDate?: DateLike;
  contractTerminationDate?: DateLike;
}): {
  periodDays: number;
  workedDays: number;
  factor: number;
  detail: string | null;
} {
  const periodDays = calculateCalendarOverlapDays({
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
  });

  const starts = [input.employeeHireDate, input.contractStartDate]
    .map(toUtcNoon)
    .filter((date): date is Date => Boolean(date));
  const ends = [
    input.employeeTerminationDate,
    input.contractEndDate,
    input.contractTerminationDate,
  ]
    .map(toUtcNoon)
    .filter((date): date is Date => Boolean(date));

  const startDate = starts.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const endDate = ends.sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const workedDays = calculateCalendarOverlapDays({
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    startDate,
    endDate,
  });
  const factor = exactDayFactor(workedDays, periodDays);

  return {
    periodDays,
    workedDays,
    factor,
    detail:
      factor > 0 && factor < 1
        ? `Pro-rated by calendar days worked: ${workedDays}/${periodDays}`
        : null,
  };
}

/**
 * Exact calendar-day fraction (days / periodDays). Money uses this fraction
 * and rounds the product to cents — the fraction itself is not rounded first.
 */
export function exactDayFactor(days: number, periodDays: number): number {
  if (periodDays <= 0 || days <= 0) {
    return 0;
  }
  return days / periodDays;
}

/** Rate × exact day fraction, rounded to the nearest cent. */
export function prorateMoney(amount: number, factor: number): number {
  return roundToCents(amount * factor);
}

/**
 * Pro-rate one contract segment's monthly pay so the payslip lines add up to
 * the pro-rated total. The total (base + all allowances) is pro-rated and
 * rounded once; each allowance is rounded to the nearest cent, and base salary
 * takes whatever is left, so any rounding cent lands on base salary.
 *
 * Example: 29 800 + 2 500 + 700 at 25/31 → total 26 612.90; allowances
 * 2 016.13 and 564.52; base 24 032.25 (not 24 032.26 + per-line rounding).
 */
export function prorateSegmentPay(input: {
  baseSalary: number;
  /** Monthly allowance amounts, in the caller's order. */
  allowances: number[];
  factor: number;
}): { baseSalary: number; allowances: number[]; total: number } {
  const fullCents = input.allowances.reduce(
    (sum, amount) => sum + toCents(amount),
    toCents(input.baseSalary),
  );
  const totalCents = toCents(fromCents(fullCents) * input.factor);
  const allowanceCents = input.allowances.map((amount) =>
    toCents(amount * input.factor),
  );
  const baseCents =
    totalCents - allowanceCents.reduce((sum, cents) => sum + cents, 0);
  return {
    baseSalary: fromCents(baseCents),
    allowances: allowanceCents.map(fromCents),
    total: fromCents(totalCents),
  };
}

/** The last day a contract earns pay: whichever of its end dates comes first. */
export function effectiveContractEnd(contract: {
  endDate?: DateLike;
  terminationDate?: DateLike;
}): Date | null {
  const ends = [contract.endDate, contract.terminationDate]
    .map(toUtcNoon)
    .filter((date): date is Date => Boolean(date));

  if (ends.length === 0) {
    return null;
  }

  return ends.sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
}

const PAY_SEGMENT_STATUSES = new Set([
  "ACTIVE",
  "SUPERSEDED",
  "EXPIRED",
  "TERMINATED",
]);

export function isPayEligibleContractStatus(status: string): boolean {
  return PAY_SEGMENT_STATUSES.has(status);
}

export type SalaryStep = { from: string; baseSalary: number };

export const toSalarySteps = (
  rows: readonly { effectiveFrom: Date; baseSalary: { toString(): string } }[],
): SalaryStep[] =>
  rows.map((row) => ({ from: isoDay(row.effectiveFrom), baseSalary: Number(row.baseSalary.toString()) }));

/** The salary on a day ("YYYY-MM-DD"), or null when nobody has said. */
export function salaryOn(
  contract: { baseSalary: number | null; salarySteps?: readonly SalaryStep[] },
  day: string,
): number | null {
  const steps = contract.salarySteps ?? [];
  if (steps.length === 0) {
    return contract.baseSalary;
  }
  const latest = steps
    .filter((step) => step.from <= day)
    .sort((a, b) => a.from.localeCompare(b.from))
    .at(-1);
  return latest?.baseSalary ?? null;
}

export type ContractPaySegmentInput = {
  id: string;
  isCurrent: boolean;
  status: string;
  startDate: DateLike;
  endDate?: DateLike;
  terminationDate?: DateLike;
  /** Null when it is not known yet. Days it covers can't be paid. */
  baseSalary: number | null;
  /** The salary from a day, when it was entered late or changed. Any order. */
  salarySteps?: SalaryStep[];
  jobTitle: string;
  currency: string;
  contractNumber?: string | null;
  allowances: Array<{
    label: string;
    amount: number;
    frequency: string;
    isTaxable: boolean;
    treatment?: Omit<
      import("@/src/modules/payroll/lib/allowance-classification").AllowancePeriodInput,
      "amount"
    >;
  }>;
};

export type ContractPaySegment = {
  contractId: string;
  contractNumber: string | null;
  jobTitle: string;
  currency: string;
  baseSalary: number;
  /** True when nobody has said what the salary is: baseSalary is then not a figure to pay. */
  salaryUnknown?: boolean;
  allowances: ContractPaySegmentInput["allowances"];
  startDate: string;
  endDate: string;
  days: number;
  factor: number;
  /** What the part-month method counted: e.g. 15 of 21 working days. Absent: calendar days. */
  counted?: number;
  countedOf?: number;
  countUnit?: string;
  detail: string | null;
};

function contractCoversDay(
  contract: ContractPaySegmentInput,
  day: Date,
): boolean {
  const start = toUtcNoon(contract.startDate);
  if (!start || start.getTime() > day.getTime()) {
    return false;
  }
  const end = effectiveContractEnd(contract);
  if (end && end.getTime() < day.getTime()) {
    return false;
  }
  return true;
}

function contractPriority(contract: ContractPaySegmentInput): number {
  let score = 0;
  if (contract.isCurrent && contract.status === "ACTIVE") {
    score += 400;
  } else if (contract.status === "ACTIVE") {
    score += 300;
  } else if (contract.status === "SUPERSEDED") {
    score += 200;
  } else if (contract.status === "EXPIRED") {
    score += 100;
  } else if (contract.status === "TERMINATED") {
    score += 50;
  }
  return score;
}

function pickContractForDay(
  contracts: ContractPaySegmentInput[],
  day: Date,
): ContractPaySegmentInput | null {
  const covering = contracts.filter((contract) =>
    contractCoversDay(contract, day),
  );
  if (covering.length === 0) {
    return null;
  }

  return [...covering].sort((left, right) => {
    const priorityDiff = contractPriority(right) - contractPriority(left);
    if (priorityDiff !== 0) {
      return priorityDiff;
    }
    const leftStart = toUtcNoon(left.startDate)?.getTime() ?? 0;
    const rightStart = toUtcNoon(right.startDate)?.getTime() ?? 0;
    if (rightStart !== leftStart) {
      return rightStart - leftStart;
    }
    return right.id.localeCompare(left.id);
  })[0]!;
}

function formatSegmentDetail(input: {
  days: number;
  periodDays: number;
  counted: number;
  countUnit: string;
  factor: number;
  contractNumber: string | null;
  startDate: string;
  endDate: string;
}): string | null {
  if (input.days <= 0) {
    return null;
  }

  const identity = input.contractNumber
    ? `${input.contractNumber} · ${input.startDate}–${input.endDate}`
    : `${input.startDate}–${input.endDate}`;

  if (input.factor > 0 && input.factor < 1) {
    return `Pro-rated by ${input.countUnit}: ${input.counted}/${input.periodDays} (${identity})`;
  }

  return `Contract period ${identity}`;
}

/**
 * Split a pay period across every pay-eligible contract that covers calendar
 * days in the employment window. Days with no contract are unpaid gaps.
 *
 * Payable interval = intersection of the pay period with **contract**
 * employment dates (startDate → endDate / terminationDate) and hire/termination.
 * Probation is not an input and must never silently shorten pay.
 *
 * When multiple contracts cover the same day (amendment overlap), prefer the
 * live current ACTIVE row, then ACTIVE, SUPERSEDED, EXPIRED, TERMINATED.
 */
export function resolveContractPaySegments(input: {
  periodStart: Date;
  periodEnd: Date;
  employeeHireDate?: DateLike;
  employeeTerminationDate?: DateLike;
  contracts: ContractPaySegmentInput[];
  /** How a part month is paid (Settings → Pay rules). Default: calendar days. */
  partMonth?: PartMonthMethod;
}): {
  periodDays: number;
  workedDays: number;
  unpaidGapDays: number;
  segments: ContractPaySegment[];
  detail: string | null;
} {
  const periodDays = calculateCalendarOverlapDays({
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
  });

  const employment = calculateCalendarProration({
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    employeeHireDate: input.employeeHireDate,
    employeeTerminationDate: input.employeeTerminationDate,
  });

  if (periodDays <= 0 || employment.workedDays <= 0) {
    return {
      periodDays,
      workedDays: 0,
      unpaidGapDays: 0,
      segments: [],
      detail:
        periodDays > 0
          ? "No calendar days worked in this period for the employee hire/termination window."
          : null,
    };
  }

  const employmentStart = toUtcNoon(input.periodStart)!;
  const employmentEnd = toUtcNoon(input.periodEnd)!;
  const hire = toUtcNoon(input.employeeHireDate);
  const termination = toUtcNoon(input.employeeTerminationDate);
  const windowStart =
    hire && hire.getTime() > employmentStart.getTime() ? hire : employmentStart;
  const windowEnd =
    termination && termination.getTime() < employmentEnd.getTime()
      ? termination
      : employmentEnd;

  const eligible = input.contracts.filter((contract) =>
    PAY_SEGMENT_STATUSES.has(contract.status),
  );

  const byId = new Map(eligible.map((contract) => [contract.id, contract]));
  const dayAssignments: Array<{
    day: Date;
    contractId: string | null;
  }> = [];

  for (
    let cursor = windowStart;
    cursor.getTime() <= windowEnd.getTime();
    cursor = addUtcDays(cursor, 1)
  ) {
    const winner = pickContractForDay(eligible, cursor);
    dayAssignments.push({
      day: cursor,
      contractId: winner?.id ?? null,
    });
  }

  const unpaidGapDays = dayAssignments.filter(
    (assignment) => assignment.contractId == null,
  ).length;

  type Range = {
    contractId: string;
    salary: number | null;
    start: Date;
    end: Date;
  };
  const ranges: Range[] = [];

  for (const assignment of dayAssignments) {
    if (!assignment.contractId) {
      continue;
    }
    const salary = salaryOn(byId.get(assignment.contractId)!, isoDay(assignment.day));
    const last = ranges[ranges.length - 1];
    if (
      last &&
      last.contractId === assignment.contractId &&
      last.salary === salary &&
      addUtcDays(last.end, 1).getTime() === assignment.day.getTime()
    ) {
      last.end = assignment.day;
      continue;
    }
    ranges.push({
      contractId: assignment.contractId,
      salary,
      start: assignment.day,
      end: assignment.day,
    });
  }

  const counting = partMonthShares(
    input.partMonth ?? "CALENDAR_DAYS",
    { start: isoDay(employmentStart), end: isoDay(employmentEnd) },
    ranges.map((range) => ({ start: isoDay(range.start), end: isoDay(range.end) })),
  );
  const segments: ContractPaySegment[] = ranges.map((range, index) => {
    const contract = byId.get(range.contractId)!;
    const days = inclusiveCalendarDays(range.start, range.end);
    const factor = counting.shares[index] ?? 0;
    const counted = counting.counted[index] ?? 0;
    const contractNumber = contract.contractNumber?.trim() || null;
    const startDate = isoDay(range.start);
    const endDate = isoDay(range.end);

    return {
      contractId: contract.id,
      contractNumber,
      jobTitle: contract.jobTitle,
      currency: contract.currency,
      baseSalary: range.salary ?? 0,
      ...(range.salary == null ? { salaryUnknown: true } : {}),
      allowances: contract.allowances,
      startDate,
      endDate,
      days,
      factor,
      counted,
      countedOf: counting.of,
      countUnit: counting.unit,
      detail: formatSegmentDetail({
        days,
        periodDays: counting.of,
        counted,
        countUnit: counting.unit,
        factor,
        contractNumber,
        startDate,
        endDate,
      }),
    };
  });

  const workedDays = segments.reduce((sum, segment) => sum + segment.days, 0);

  let detail: string | null = null;
  if (segments.length === 0) {
    detail =
      employment.workedDays > 0
        ? "No active, superseded, expired, or terminated contract covers this pay period."
        : null;
  } else if (segments.length > 1 || unpaidGapDays > 0) {
    const parts = [
      `Split across ${segments.length} contract segment${segments.length === 1 ? "" : "s"} (${workedDays}/${periodDays} paid days)`,
    ];
    if (unpaidGapDays > 0) {
      parts.push(`${unpaidGapDays} unpaid gap day${unpaidGapDays === 1 ? "" : "s"}`);
    }
    detail = `${parts.join("; ")}.`;
  } else {
    detail = segments[0]?.detail ?? null;
  }

  return {
    periodDays,
    workedDays,
    unpaidGapDays,
    segments,
    detail,
  };
}

/** Prisma-friendly where clause for contracts that may earn in a pay period. */
export function employmentContractsOverlappingPeriodWhere<
  TEmployeeId extends string | { in: string[] },
>(
  employeeId: TEmployeeId,
  periodStart: Date,
  periodEnd: Date,
): {
  employeeId: TEmployeeId;
  status: { in: Array<"ACTIVE" | "SUPERSEDED" | "EXPIRED" | "TERMINATED"> };
  startDate: { lte: Date };
  AND: Array<{
    OR: Array<
      | { endDate: null }
      | { endDate: { gte: Date } }
      | { terminationDate: { gte: Date } }
    >;
  }>;
} {
  return {
    employeeId,
    status: {
      in: ["ACTIVE", "SUPERSEDED", "EXPIRED", "TERMINATED"],
    },
    startDate: { lte: periodEnd },
    AND: [
      {
        OR: [
          { endDate: null },
          { endDate: { gte: periodStart } },
          { terminationDate: { gte: periodStart } },
        ],
      },
    ],
  };
}
