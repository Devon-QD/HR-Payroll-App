/**
 * "No pay" months for one employee (PayrollSuspension).
 *
 * Month-granular: a suspension covers whole calendar months, from
 * `startsOn` (first day of the first month) to `endsOn` (last day of the
 * last month, or open-ended). A regular pay run whose period touches one of
 * those months creates the employee's payslip as EXCLUDED with the reason,
 * so no salary is calculated into the run's totals or paid. Payment
 * instructions are never touched.
 */

export const PAYROLL_SUSPENSION_REASON_PREFIX = "Payroll suspended";
export const PAYROLL_SUSPENSION_REASON_MAX = 300;

export type PayrollSuspensionLike = {
  id: string;
  employeeId: string;
  startsOn: Date;
  endsOn: Date | null;
  reason: string;
  endedAt: Date | null;
};

/** Year*12 + zero-based month, read in UTC (DB DATE columns are UTC midnight). */
function monthIndex(date: Date): number {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/** True when the suspension is in force for any month of the pay period. */
export function suspensionAppliesToPeriod(
  suspension: Pick<PayrollSuspensionLike, "startsOn" | "endsOn" | "endedAt">,
  period: { periodStart: Date; periodEnd: Date },
): boolean {
  if (suspension.endedAt != null) {
    return false;
  }
  if (monthIndex(suspension.startsOn) > monthIndex(period.periodEnd)) {
    return false;
  }
  if (
    suspension.endsOn != null &&
    monthIndex(suspension.endsOn) < monthIndex(period.periodStart)
  ) {
    return false;
  }
  return true;
}

/** employeeId → the first applicable suspension, for one pay period. */
export function suspensionsByEmployeeForPeriod<
  T extends Pick<
    PayrollSuspensionLike,
    "employeeId" | "startsOn" | "endsOn" | "endedAt"
  >,
>(
  suspensions: readonly T[],
  period: { periodStart: Date; periodEnd: Date },
): Map<string, T> {
  const result = new Map<string, T>();
  const ordered = [...suspensions].sort(
    (a, b) => a.startsOn.getTime() - b.startsOn.getTime(),
  );
  for (const suspension of ordered) {
    if (result.has(suspension.employeeId)) {
      continue;
    }
    if (suspensionAppliesToPeriod(suspension, period)) {
      result.set(suspension.employeeId, suspension);
    }
  }
  return result;
}

/** Exclusion reason written on the payslip; recognisable for undo on resume. */
export function suspensionExclusionReason(reason: string): string {
  return `${PAYROLL_SUSPENSION_REASON_PREFIX}: ${reason.trim()}`;
}

export function isSuspensionExclusionReason(
  exclusionReason: string | null | undefined,
): boolean {
  return (exclusionReason ?? "").startsWith(
    `${PAYROLL_SUSPENSION_REASON_PREFIX}:`,
  );
}

function parseMonthKey(value: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

export type ParsedSuspensionInput =
  | { ok: true; startsOn: Date; endsOn: Date | null; reason: string }
  | {
      ok: false;
      message: string;
      field: "fromMonth" | "toMonth" | "reason";
    };

/**
 * Validate the form: months as YYYY-MM (from `<input type="month">`),
 * optional end month, required reason.
 */
export function parseSuspensionInput(input: {
  fromMonth: string;
  toMonth: string;
  reason: string;
}): ParsedSuspensionInput {
  const from = parseMonthKey(input.fromMonth);
  if (!from) {
    return { ok: false, field: "fromMonth", message: "Choose the first month with no pay." };
  }
  const toRaw = input.toMonth.trim();
  const to = toRaw ? parseMonthKey(toRaw) : null;
  if (toRaw && !to) {
    return { ok: false, field: "toMonth", message: "Choose a valid last month, or leave it blank." };
  }
  const startsOn = new Date(Date.UTC(from.year, from.month - 1, 1));
  const endsOn = to ? new Date(Date.UTC(to.year, to.month, 0)) : null;
  if (endsOn && endsOn.getTime() < startsOn.getTime()) {
    return { ok: false, field: "toMonth", message: "The last month must be on or after the first month." };
  }
  const reason = input.reason.trim().replace(/\s+/g, " ");
  if (!reason) {
    return { ok: false, field: "reason", message: "Enter a reason." };
  }
  if (reason.length > PAYROLL_SUSPENSION_REASON_MAX) {
    return {
      ok: false,
      field: "reason",
      message: `Keep the reason under ${PAYROLL_SUSPENSION_REASON_MAX} characters.`,
    };
  }
  return { ok: true, startsOn, endsOn, reason };
}

const MONTH_LABEL = new Intl.DateTimeFormat("en-TT", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Jan 2027", "Jan 2027 – Mar 2027", "From Jan 2027 (until resumed)". */
export function formatSuspensionRange(
  suspension: Pick<PayrollSuspensionLike, "startsOn" | "endsOn">,
): string {
  const start = MONTH_LABEL.format(suspension.startsOn);
  if (suspension.endsOn == null) {
    return `From ${start} (until resumed)`;
  }
  const end = MONTH_LABEL.format(suspension.endsOn);
  return start === end ? start : `${start} – ${end}`;
}

/** Current / upcoming (not ended, not already finished) as of a date. */
export function isSuspensionCurrentOrUpcoming(
  suspension: Pick<PayrollSuspensionLike, "endsOn" | "endedAt">,
  asOf: Date = new Date(),
): boolean {
  if (suspension.endedAt != null) {
    return false;
  }
  if (suspension.endsOn == null) {
    return true;
  }
  return monthIndex(suspension.endsOn) >= monthIndex(asOf);
}
