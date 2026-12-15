import { formatDisplayDate } from "@/src/lib/format";
import {
  effectiveContractEnd,
  isPayEligibleContractStatus,
  salaryOn,
  type SalaryStep,
} from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { SALARY_UNKNOWN } from "@/src/modules/payroll/lib/payroll-readiness";

export type LeftOutPerson = {
  employeeId: string;
  name: string;
  number: string;
  /** Plain words, never an amount. */
  reason: string;
  /** Nothing stops them any more, so they can be added. */
  ready: boolean;
};

export type CoverageContract = {
  status: string;
  startDate: Date;
  endDate: Date | null;
  terminationDate: Date | null;
  baseSalary: number | null;
  salarySteps: SalaryStep[];
};

const iso = (date: Date) => date.toISOString().slice(0, 10);
const nextDay = (value: string) => iso(new Date(Date.parse(`${value}T00:00:00.000Z`) + 86_400_000));

/** Why these days can't be paid on these contracts, or null when they can. */
export function coverageProblem(
  contracts: readonly CoverageContract[],
  period: { periodStart: Date; periodEnd: Date },
): string | null {
  const [from, to] = [iso(period.periodStart), iso(period.periodEnd)];
  const spans = contracts
    .filter((contract) => isPayEligibleContractStatus(contract.status))
    .map((contract) => {
      const end = effectiveContractEnd(contract);
      return { contract, from: iso(contract.startDate) > from ? iso(contract.startDate) : from, to: end && iso(end) < to ? iso(end) : to };
    })
    .filter((span) => span.from <= span.to);
  if (spans.length === 0) {
    const next = contracts.filter((contract) => isPayEligibleContractStatus(contract.status) && iso(contract.startDate) > to).map((contract) => iso(contract.startDate)).sort()[0];
    return next ? `Their contract starts on ${formatDisplayDate(next)}, after this period.` : "No contract covers this period.";
  }
  for (const span of spans) {
    for (let day = span.from; day <= span.to; day = nextDay(day)) {
      if (salaryOn(span.contract, day) === null) return SALARY_UNKNOWN;
    }
  }
  return null;
}

/** True when the only thing missing for the period is a contract or a salary. */
export const waitsForContractOrSalary = (issues: readonly string[]) =>
  issues.length > 0 && issues.every((issue) => /^Salary not known|^No (active, superseded|contract covers|calendar days worked)|^Hours for .+ are not approved yet\./.test(issue));
