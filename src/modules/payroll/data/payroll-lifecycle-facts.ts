import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import { blockersFor, type RequirementFact } from "@/src/core/lifecycle/requirements";
import { getEmployeePayrollSetup } from "@/src/modules/payroll/data/get-employee-payroll-setup";

const NO_SALARY = "Current contract has no base salary.";

/** What stops payroll for this person, worded without any amounts. */
export function payrollFacts(
  employeeId: string,
  setup: { hasContract: boolean; hasProfile: boolean; blockingIssues: string[] },
): RequirementFact[] {
  const href = `/payroll/employees/${employeeId}`;
  const noSalary = setup.blockingIssues.includes(NO_SALARY);
  const others = [
    ...(setup.hasProfile ? [] : ["Payroll profile not set up."]),
    ...setup.blockingIssues.filter((issue) => issue !== NO_SALARY),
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
  const setup = await getEmployeePayrollSetup(employeeId, {
    includeStatutoryPreview: false,
    includeFinancialInstitutions: false,
    includePriorDocuments: false,
  });
  return setup && {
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
