import { prisma } from "@/lib/prisma";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import { blockersFor, type RequirementFact } from "@/src/core/lifecycle/requirements";
import { SALARY_UNKNOWN, SALARY_ZERO } from "@/src/modules/payroll/lib/payroll-readiness";
import { getEmployeePayrollSetup } from "@/src/modules/payroll/data/get-employee-payroll-setup";

const NO_SALARY: string[] = [SALARY_UNKNOWN, SALARY_ZERO];

/** What stops payroll for this person, worded without any amounts. */
export function payrollFacts(
  employeeId: string,
  setup: { hasContract: boolean; hasProfile: boolean; blockingIssues: string[]; notPaidHere?: boolean },
): RequirementFact[] {
  const href = `/payroll/employees/${employeeId}`;
  if (setup.notPaidHere) {
    const settled = { area: "PAYROLL", state: "NOT_APPLICABLE", reason: "They are not paid through this payroll.", gates: ["AREA", "FINAL_COMPLETION"], waitingOn: null, href } as const;
    return [
      { ...settled, gates: [...settled.gates], key: "payroll:salary", label: "Salary" },
      { ...settled, gates: [...settled.gates], key: "payroll:setup", label: "Payroll details" },
    ];
  }
  const noSalary = setup.blockingIssues.some((issue) => NO_SALARY.includes(issue));
  const others = [
    ...(setup.hasProfile ? [] : ["Payroll profile not set up."]),
    ...setup.blockingIssues.filter((issue) => !NO_SALARY.includes(issue)),
  ];
  return [
    {
      key: "payroll:salary",
      area: "PAYROLL",
      label: "Salary",
      state: setup.hasContract && !noSalary ? "MET" : "OUTSTANDING",
      reason: !setup.hasContract
        ? "There is no current contract, so no salary is set. Payroll works month by month."
        : noSalary
          ? "No salary has been entered yet. It is unknown, not zero."
          : null,
      // Payroll itself accepts someone with no contract, so that only informs.
      gates: setup.hasContract ? ["AREA", "FINAL_COMPLETION"] : ["FINAL_COMPLETION"],
      waitingOn: "PAYROLL",
      href,
    },
    {
      key: "payroll:setup",
      area: "PAYROLL",
      label: "Payroll details",
      state: others.length ? "OUTSTANDING" : "MET",
      reason: others.length ? others.join(" ") : null,
      gates: ["AREA", "FINAL_COMPLETION"],
      waitingOn: "PAYROLL",
      href,
    },
  ];
}

async function readSetup(employeeId: string) {
  const [setup, standing] = await Promise.all([
    getEmployeePayrollSetup(employeeId, {
      includeStatutoryPreview: false,
      includeFinancialInstitutions: false,
      includePriorDocuments: false,
    }),
    prisma.employeePayrollStanding.findUnique({ where: { employeeId }, select: { paidHere: true } }),
  ]);
  return setup && {
    notPaidHere: standing?.paidHere === false,
    hasContract: setup.currentContract != null,
    hasProfile: setup.profile != null,
    blockingIssues: setup.readiness.blockingIssues,
  };
}

export async function loadPayrollFacts(subject: Pick<LifecycleSubject, "employeeId">): Promise<RequirementFact[]> {
  const setup = await readSetup(subject.employeeId);
  if (!setup) throw new Error("Payroll setup could not be read.");
  return payrollFacts(subject.employeeId, setup);
}

/** Why payroll can't pay this person yet; empty when it can. */
export async function payrollProblems(employeeId: string): Promise<string[]> {
  const setup = await readSetup(employeeId);
  if (!setup) return ["Payroll setup could not be evaluated."];
  return blockersFor(payrollFacts(employeeId, setup), "AREA").flatMap((fact) => fact.reason ?? fact.label);
}
