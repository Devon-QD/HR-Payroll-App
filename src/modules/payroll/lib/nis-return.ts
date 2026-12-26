/**
 * NIS monthly return for Trinidad and Tobago: the NI 184 (contribution
 * schedule, one line per employee) and the NI 187 (summary), built from
 * POSTED payslips for one calendar month. Client-safe, no Prisma.
 *
 * Rules from NIBTT's "Completing the NI 184 / NI 187" employer guide
 * (checked 5 Dec 2026):
 * - one NI 187 per type of pay period (weekly, fortnightly, monthly);
 * - contribution period no longer than one month;
 * - weeks = Mondays in the period; "value of contribution due weekly" is the
 *   total (employee 1/3 + employer 2/3) for one week;
 * - date of birth and date employed only for people who started this period;
 *   last date worked only for people who left;
 * - submit and pay by the last day of the month, at the latest the 15th of
 *   the following month (penalty 25% after the 15th).
 */

import { monthlyDueDate, td4DueOn } from "@/src/modules/payroll/lib/pay-rules";
import { addCents, fromCents, toCents } from "@/src/modules/payroll/lib/money";
import { isValidNisNumber, normaliseNisNumber } from "@/src/modules/payroll/lib/td4";

export type Ni184Line = {
  employeeId: string;
  employeeNumber: string;
  nisNumber: string;
  nisNumberValid: boolean;
  surname: string;
  firstName: string;
  /** Only for people who started in the period. */
  dateOfBirth: string | null;
  dateEmployed: string | null;
  /** Only for people who left in the period. */
  lastDateWorked: string | null;
  salaryForPeriod: number;
  weeks: number;
  /** Employee + employer for one week. */
  weeklyContribution: number;
  totalContribution: number;
  employeeShare: number;
  employerShare: number;
  classCode: string | null;
};

export type Ni184PayslipInput = {
  employeeId: string;
  employeeNumber: string;
  nisNumber: string | null;
  firstName: string;
  lastName: string;
  dateOfBirth: Date | null;
  hireDate: Date | null;
  terminationDate: Date | null;
  grossPay: number;
  nis: {
    classCode: string | null;
    weeksInPeriod: number;
    employeeWeekly: number;
    employerWeekly: number;
    employeeMonthly: number;
    employerMonthly: number;
  } | null;
  /** Employer NIS (incl. Class Z) for the period, from the payslip. */
  employerPeriod: number;
  employeePeriod: number;
  isCorrection?: boolean;
};

function iso(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

function within(date: Date | null, start: string, end: string) {
  const value = iso(date);
  return value != null && value >= start && value <= end;
}

/** NI 184 lines for one period; payslips without NIS are left off. */
export function buildNi184Lines(input: {
  periodStart: string;
  periodEnd: string;
  slips: Ni184PayslipInput[];
}): Ni184Line[] {
  const byEmployee = new Map<string, Ni184Line>();
  for (const slip of input.slips) {
    const employeeCents = toCents(slip.employeePeriod);
    const employerCents = toCents(slip.employerPeriod);
    // A correction can change the pay without moving the NIS class.
    if (employeeCents === 0 && employerCents === 0 && !slip.isCorrection) continue;
    const weeks = slip.nis?.weeksInPeriod ?? 0;
    const started = within(slip.hireDate, input.periodStart, input.periodEnd);
    const left = within(slip.terminationDate, input.periodStart, input.periodEnd);
    const nisNumber = normaliseNisNumber(slip.nisNumber);
    const existing = byEmployee.get(slip.employeeId);
    if (existing) {
      // A second payslip in the month (e.g. a supplementary run).
      existing.salaryForPeriod = fromCents(addCents(toCents(existing.salaryForPeriod), toCents(slip.grossPay)));
      existing.employeeShare = fromCents(addCents(toCents(existing.employeeShare), employeeCents));
      existing.employerShare = fromCents(addCents(toCents(existing.employerShare), employerCents));
      if (existing.weeks === 0) existing.weeks = weeks;
      existing.classCode ??= slip.nis?.classCode ?? null;
      existing.totalContribution = fromCents(addCents(toCents(existing.employeeShare), toCents(existing.employerShare)));
      if (existing.weeks > 0) existing.weeklyContribution = fromCents(Math.round(toCents(existing.totalContribution) / existing.weeks));
      continue;
    }
    byEmployee.set(slip.employeeId, {
      employeeId: slip.employeeId,
      employeeNumber: slip.employeeNumber,
      nisNumber,
      nisNumberValid: isValidNisNumber(nisNumber),
      surname: slip.lastName.trim(),
      firstName: slip.firstName.trim(),
      dateOfBirth: started ? iso(slip.dateOfBirth) : null,
      dateEmployed: started ? iso(slip.hireDate) : null,
      lastDateWorked: left ? iso(slip.terminationDate) : null,
      salaryForPeriod: slip.grossPay,
      weeks,
      weeklyContribution: weeks > 0 ? fromCents(Math.round((employeeCents + employerCents) / weeks)) : 0,
      totalContribution: fromCents(employeeCents + employerCents),
      employeeShare: fromCents(employeeCents),
      employerShare: fromCents(employerCents),
      classCode: slip.nis?.classCode ?? null,
    });
  }
  // A correction can take the whole month's NIS back.
  return [...byEmployee.values()].filter((line) => line.totalContribution > 0).sort((a, b) => a.surname.localeCompare(b.surname) || a.firstName.localeCompare(b.firstName));
}

export type Ni187Summary = {
  employeesAtEndOfPreviousPeriod: number;
  employeesWhoLeft: number;
  employeesWhoStarted: number;
  employeesAtEndOfThisPeriod: number;
  employeesBeingPaidFor: number;
  weeksInPeriod: number;
  totalContributionsPaid: number;
  contributionsDue: number;
  employeeShare: number;
  employerShare: number;
  /** Paid-for count differs from the head count the form arrives at. */
  headCountMismatch: boolean;
};

/** NI 187 figures. `previousPeriodCount` is how many were paid for last month. */
export function buildNi187Summary(input: {
  lines: Ni184Line[];
  previousPeriodCount: number;
  weeksInPeriod: number;
}): Ni187Summary {
  const started = input.lines.filter((line) => line.dateEmployed).length;
  const left = input.lines.filter((line) => line.lastDateWorked).length;
  const atEnd = input.previousPeriodCount - left + started;
  const paidFor = input.lines.length;
  const employeeCents = input.lines.reduce((sum, line) => addCents(sum, toCents(line.employeeShare)), 0);
  const employerCents = input.lines.reduce((sum, line) => addCents(sum, toCents(line.employerShare)), 0);
  return {
    employeesAtEndOfPreviousPeriod: input.previousPeriodCount,
    employeesWhoLeft: left,
    employeesWhoStarted: started,
    employeesAtEndOfThisPeriod: atEnd,
    employeesBeingPaidFor: paidFor,
    weeksInPeriod: input.weeksInPeriod,
    totalContributionsPaid: paidFor * input.weeksInPeriod,
    contributionsDue: fromCents(employeeCents + employerCents),
    employeeShare: fromCents(employeeCents),
    employerShare: fromCents(employerCents),
    headCountMismatch: atEnd !== paidFor,
  };
}

/** Due dates for a payroll month: NIS, PAYE and Health Surcharge, by the Pay rules' day of the next month (15th by default). */
export function monthlyFilingDueDate(periodKey: string, dueDay?: number): string | null {
  return monthlyDueDate(periodKey, dueDay);
}

/** TD4 certificates and the TD4 Summary: the Pay rules' day of the following year (28 February by default). */
export function td4DueDate(incomeYear: number, due?: string): string {
  return td4DueOn(incomeYear, due);
}
