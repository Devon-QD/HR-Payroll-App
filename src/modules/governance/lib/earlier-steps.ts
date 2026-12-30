/** A route saved on the earlier settings pages, read as a workflow. One reader, so it goes where a policy would send it. */
import { linearGraph } from "./graph";
import { newStage } from "./graph-edit";
import type { StageSelector, WorkflowGraph } from "./model";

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
