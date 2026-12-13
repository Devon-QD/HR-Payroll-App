import { formatDisplayDate } from "@/src/lib/format";
import type { SalaryStep } from "@/src/modules/payroll/lib/payroll-period-adjustments";

export type SalaryContract = {
  /** "YYYY-MM-DD" throughout. */
  start: string;
  end: string | null;
  /** Null when nobody has said what it is. */
  salary: number | null;
  steps: readonly SalaryStep[];
};

export type SalaryStepKind = "ENTERED" | "CHANGED" | "CARRIED";

export type SalaryChangePlan =
  | { ok: false; field: "salary" | "from"; message: string }
  | {
      ok: true;
      /** Written in this order. A day that already has a step is corrected. */
      steps: (SalaryStep & { kind: SalaryStepKind })[];
      /** What the contract itself says afterwards: the latest salary. */
      latest: number;
      before: number | null;
    };

const refuse = (field: "salary" | "from", message: string): SalaryChangePlan => ({ ok: false, field, message });

/**
 * What to write when Payroll enters a salary, or changes it from a day. Days
 * before the change keep what they had, so nothing already paid is reworded.
 */
export function planSalaryChange(contract: SalaryContract, change: { from: string; salary: number }, today: string): SalaryChangePlan {
  const { from, salary } = change;
  if (!Number.isFinite(salary) || salary <= 0) return refuse("salary", "Enter a monthly salary above zero.");
  if (salary >= 1e12 || Math.abs(salary * 100 - Math.round(salary * 100)) > 1e-4) return refuse("salary", "Enter an amount in dollars and cents.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return refuse("from", "Say from which day.");
  if (from < contract.start) return refuse("from", `The contract starts on ${formatDisplayDate(contract.start)}. The salary can't start before it.`);
  if (contract.end && from > contract.end) return refuse("from", `The contract ended on ${formatDisplayDate(contract.end)}.`);

  if (contract.salary === null) {
    // Otherwise the days in between would stay unknown and could never be paid.
    if (from !== contract.start) return refuse("from", "Enter the salary from the start of the contract first, then any change after it.");
    return { ok: true, steps: [{ from, baseSalary: salary, kind: "ENTERED" }], latest: salary, before: null };
  }
  if (from > today) return refuse("from", "A change from a future day is made on the contract, by HR.");

  const known = contract.steps.length > 0 ? [...contract.steps] : [{ from: contract.start, baseSalary: contract.salary }];
  known.sort((a, b) => a.from.localeCompare(b.from));
  const before = known.filter((step) => step.from <= from).at(-1)?.baseSalary ?? null;
  if (before === salary) return refuse("salary", "That is already the salary on that day.");
  const last = known.at(-1)!;
  return {
    ok: true,
    steps: [
      ...(contract.steps.length === 0 && from !== contract.start
        ? [{ from: contract.start, baseSalary: contract.salary, kind: "CARRIED" as const }]
        : []),
      { from, baseSalary: salary, kind: "CHANGED" as const },
    ],
    latest: last.from > from ? last.baseSalary : salary,
    before,
  };
}
