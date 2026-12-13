/** Pure helpers for moving leave from the earlier engine to this one. */
import type { RouteResolution, WorkflowDefinitionStepSpec } from "@/src/modules/workflow/lib/engine-types";
import { newStage } from "./graph-edit";
import type { Stage } from "./model";

/** The earlier engine's steps as stages with the same actions and officers. */
export function stagesFromSteps(steps: WorkflowDefinitionStepSpec[]): Stage[] {
  let level = 0;
  return [...steps].sort((a, b) => a.sequence - b.sequence).map((s, i) => {
    const reporting = s.assigneeRule === "REPORTING_LINE" || s.assigneeRule === "HIGHER_REPORTING_LINE";
    if (reporting) level = s.assigneeRule === "REPORTING_LINE" ? 1 : level + 1;
    return newStage({ version: 1, stages: [], transitions: [] }, {
      key: `stage${i + 1}`,
      name: s.label?.trim() || (s.action === "APPROVE" ? "Approval" : "Acknowledgement"),
      action: s.action,
      selector: reporting ? { kind: "RELATIONSHIP", contextCode: null, level } : s.assigneeRule === "NAMED_POSITION" ? { kind: "POSITION", positionId: s.positionId ?? "" } : { kind: "CAPABILITY", capabilityCode: s.capabilityCode ?? "leave.manage" },
      reminderAfterHours: s.reminderAfterHours ?? 48,
    });
  });
}

/**
 * Where nobody stands above a person, the earlier engine used the department
 * head or the HR pool. Say so in the workflow, rather than holding the request.
 */
export function withTopOfLine(stages: Stage[], held: Set<string>, route: RouteResolution): Stage[] {
  if (!route.ok) return stages;
  return stages.map((s, i) => {
    const source = route.steps[i]?.routeSource;
    if (!held.has(s.key) || s.selector.kind !== "RELATIONSHIP") return s;
    if (source === "DEPARTMENT_HEAD") return { ...s, selector: { kind: "DEPARTMENT_HEAD" } };
    if (source === "HR_FALLBACK") return { ...s, selector: { kind: "CAPABILITY", capabilityCode: route.steps[i]?.capabilityCode ?? "leave.manage" } };
    return s;
  });
}

export type Verdict = "SAME" | "COVER" | "ONE_SIGNATURE" | "DIFFERENT" | "BLOCKED" | "NO_ROUTE_EITHER";
export const POOL = "pool";
export type Who = { id: string; text: string };

/** Pure: what changed between two worked-out routes. */
export function judge(today: Who[] | null, next: Who[] | null, hints: { cover: boolean; consolidated: boolean }): Verdict {
  if (!next) return today ? "BLOCKED" : "NO_ROUTE_EITHER";
  if (!today) return "DIFFERENT";
  if (today.length === next.length && today.every((t, i) => t.id === next[i]!.id)) return "SAME";
  // The same people in the same order, but a repeated officer signs once.
  const collapse = (list: Who[]) => list.filter((x, i) => x.id === POOL || list.findIndex((y) => y.id === x.id) === i).map((x) => x.id).join();
  if (hints.consolidated && collapse(today) === collapse(next)) return "ONE_SIGNATURE";
  return hints.cover ? "COVER" : "DIFFERENT";
}
