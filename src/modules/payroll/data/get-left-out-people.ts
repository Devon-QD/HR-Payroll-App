import { prisma } from "@/lib/prisma";
import type { WorkforceCategory } from "@/generated/prisma/client";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import { coverageProblem, type LeftOutPerson } from "@/src/modules/payroll/lib/left-out";
import { toSalarySteps } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import { suspensionExclusionReason } from "@/src/modules/payroll/lib/payroll-suspension";
import { loadSuspendedEmployeesForPeriod } from "@/src/modules/payroll/services/payroll-suspensions";

export const coverageContractSelect = {
  status: true,
  startDate: true,
  endDate: true,
  terminationDate: true,
  baseSalary: true,
  salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
} as const;

export const toCoverageContract = <T extends { baseSalary: { toString(): string } | null; salarySteps: { effectiveFrom: Date; baseSalary: { toString(): string } }[] }>(row: T) => ({
  ...row,
  baseSalary: row.baseSalary === null ? null : Number(row.baseSalary.toString()),
  salarySteps: toSalarySteps(row.salarySteps),
});

/**
 * Everybody in the group who works here in the period and is not on the run,
 * with why. People this payroll doesn't pay are not expected, so not named.
 */
export async function findLeftOutPeople(input: {
  organizationId: string;
  payeeGroup: string;
  periodStart: Date;
  periodEnd: Date;
  /** Employee ids with a payslip on the run, included or not. */
  onRun: readonly string[];
}): Promise<LeftOutPerson[]> {
  const on = new Set(input.onRun);
  const readiness = await getPayrollReadiness({
    includeFileCompleteness: false,
    taxYearAsOf: false,
    workforceCategories: [input.payeeGroup],
  });
  const missing = readiness.rows.filter((row) => !on.has(row.employeeId));
  if (missing.length === 0) return [];
  const [people, suspended] = await Promise.all([
    // board-allowed: a pay run for the Board has to name who is missing too.
    prisma.employee.findMany({
      where: {
        id: { in: missing.map((row) => row.employeeId) },
        organizationId: input.organizationId,
        workforceCategory: input.payeeGroup as WorkforceCategory,
        hireDate: { lte: input.periodEnd },
      },
      select: { id: true, contracts: { select: coverageContractSelect } },
    }),
    loadSuspendedEmployeesForPeriod(input),
  ]);
  const byId = new Map(people.map((person) => [person.id, person]));
  return missing.flatMap((row) => {
    const person = byId.get(row.employeeId);
    if (!person) return [];
    const suspension = suspended.get(row.employeeId);
    const coverage = coverageProblem(person.contracts.map(toCoverageContract), input);
    const issues = [...new Set([...row.blockingIssues, ...(coverage ? [coverage] : [])])];
    const reason = suspension ? suspensionExclusionReason(suspension) : issues.join(" ") || "Ready now.";
    return [{ employeeId: row.employeeId, name: row.displayName, number: row.employeeNumber, reason, ready: !suspension && issues.length === 0 }];
  });
}
