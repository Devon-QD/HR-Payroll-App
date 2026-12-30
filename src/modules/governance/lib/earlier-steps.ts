/** A route saved on the earlier settings pages, read as a workflow. One reader, so it goes where a policy would send it. */
import { MANAGER_CODES, resolveStage } from "./authority";
import { linearGraph } from "./graph";
import { newStage } from "./graph-edit";
import type { OrgSnapshot, StageSelector, WorkflowGraph } from "./model";

export type EarlierStep = { assigneeKind: "IMMEDIATE_SUPERVISOR" | "REPORTING_LINE_MANAGER" | "POSITION" | "CAPABILITY"; capabilityCode?: string | null; positionId?: string | null; label?: string | null };

export function graphFromSteps(steps: readonly EarlierStep[], action: "APPROVE" | "ACKNOWLEDGE" = "APPROVE"): WorkflowGraph {
  let level = 0;
  return linearGraph(steps.map((s, i) => {
    if (s.assigneeKind === "IMMEDIATE_SUPERVISOR") level = 1;
    if (s.assigneeKind === "REPORTING_LINE_MANAGER") level += 1;
    const selector: StageSelector =
      s.assigneeKind === "POSITION" ? { kind: "POSITION", positionId: s.positionId ?? "" }
      : s.assigneeKind === "CAPABILITY" ? { kind: "CAPABILITY", capabilityCode: s.capabilityCode ?? "leave.manage" }
      : { kind: "RELATIONSHIP", contextCode: null, level };
    return newStage({ version: 1, stages: [], transitions: [] }, { key: `stage${i + 1}`, name: s.label?.trim() || (action === "APPROVE" ? "Approval" : "Acknowledgement"), action, selector, reminderAfterHours: 48 });
  }));
}

export type RoutedStep = {
  label: string; userId: string | null; name: string | null; positionTitle: string | null;
  /** Anyone with this permission, when it is not one person. */
  capabilityCode: string | null;
  source: "PERSON" | "POOL" | "FALLBACK"; note: string | null;
};

export const codesIn = (steps: readonly EarlierStep[]) => [...new Set([...MANAGER_CODES, ...steps.flatMap((s) => s.capabilityCode ?? [])])];

export function routeSteps(org: OrgSnapshot, input: { employeeId: string; requestType: string; steps: readonly EarlierStep[]; action?: "APPROVE" | "ACKNOWLEDGE"; /** Who takes it when nobody on the line can. */ pool: string; /** The person themselves, whether or not they are away. */ ignoreAway?: boolean; at?: Date }): RoutedStep[] {
  const request = { requestType: input.requestType, subjectEmployeeId: input.employeeId, days: null, amount: null, asOf: input.at ?? new Date(), facts: {}, ...(input.ignoreAway ? { ignoreAway: true } : {}) };
  return graphFromSteps(input.steps, input.action).stages.map((stage, i): RoutedStep => {
    const label = input.steps[i]!.label?.trim() || `Step ${i + 1}`, found = resolveStage(org, stage, request);
    const officer = found.status === "RESOLVED" ? found.officers[0]! : null;
    if (!officer) return { label, userId: null, name: null, positionTitle: null, capabilityCode: input.pool, source: "FALLBACK", note: "reason" in found ? found.reason : null };
    const note = found.trace.filter((t) => t.ok).at(-1)?.note ?? null;
    if (officer.userId) return { label, userId: officer.userId, name: officer.name, positionTitle: officer.positionTitle, capabilityCode: null, source: "PERSON", note };
    return { label, userId: null, name: null, positionTitle: null, capabilityCode: officer.capabilityCode ?? input.pool, source: found.status === "RESOLVED" && found.atTop ? "FALLBACK" : "POOL", note: found.status === "RESOLVED" && found.atTop ? found.trace[0]!.note : null };
  });
}
