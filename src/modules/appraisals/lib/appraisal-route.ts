/** The whole appraisal at a glance: six steps, who does each, and where it has reached. Pure. */
import { stageIndex, type AppraisalStageValue, type FlowFacts } from "@/src/modules/appraisals/lib/appraisal-flow";

export type RouteStep = { label: string; who: string; state: "done" | "now" | "later" };

/** The stages each step covers. A query is part of the employee's review. */
const STEPS: { label: string; stages: AppraisalStageValue[] }[] = [
  { label: "Rate", stages: ["RATING"] },
  { label: "Final ratings", stages: ["FINALISING"] },
  { label: "Review", stages: ["EMPLOYEE_REVIEW", "QUERIED"] },
  { label: "Sign", stages: ["SIGN_OFF"] },
  { label: "HR checks", stages: ["HR_REVIEW"] },
  { label: "Approve", stages: ["GM_APPROVAL"] },
];

const pair = (employee: string, supervisor: string, employeeDone: boolean, supervisorDone: boolean, doing: string) => {
  if (employeeDone === supervisorDone) return `${employee} and ${supervisor}`;
  return employeeDone ? `${employee} has. ${supervisor} still ${doing}.` : `${supervisor} has. ${employee} still ${doing}.`;
};

/** Null for a cancelled appraisal: it is not going anywhere. */
export function appraisalRoute(
  facts: Pick<FlowFacts, "stage" | "employeeSubmitted" | "supervisorSubmitted" | "employeeSigned" | "supervisorSigned">,
  names: { employee: string; supervisor: string | null },
): RouteStep[] | null {
  if (facts.stage === "CANCELLED") return null;
  const employee = names.employee;
  const supervisor = names.supervisor ?? "The supervisor";
  const at = stageIndex(facts.stage);
  return STEPS.map(({ label, stages }) => {
    const state = stages.includes(facts.stage) ? "now" : stageIndex(stages[stages.length - 1]!) < at ? "done" : "later";
    const now = state === "now";
    const who =
      label === "Rate"
        ? now ? pair(employee, supervisor, facts.employeeSubmitted, facts.supervisorSubmitted, "has to rate") : `${employee} and ${supervisor}`
        : label === "Final ratings"
          ? supervisor
          : label === "Review"
            ? facts.stage === "QUERIED" ? `${supervisor} answers a query` : employee
            : label === "Sign"
              ? now ? pair(employee, supervisor, facts.employeeSigned, facts.supervisorSigned, "has to sign") : `${employee} and ${supervisor}`
              : label === "HR checks" ? "HR" : "General Manager";
    return { label, who, state };
  });
}
