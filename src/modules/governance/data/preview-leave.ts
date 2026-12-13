import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { ACTION_LABEL } from "@/src/modules/governance/lib/model";
import { simulate } from "@/src/modules/governance/lib/plan";
import { chooseWorkflow, loadPublished } from "@/src/modules/governance/services/templates";
import type { LeaveRequestRoutePreview } from "@/src/modules/hr/actions/preview-leave-request-route";
import type { LeaveCategoryPipelineKey } from "@/src/modules/hr/lib/leave-category-pipeline";

/** The route shown on the leave form, worked out by the live resolver. */
export async function previewGovernedLeave(input: { organizationId: string; employeeId: string; category: LeaveCategoryPipelineKey }): Promise<LeaveRequestRoutePreview> {
  const now = new Date();
  const [org, published] = await Promise.all([loadOrgSnapshot(input.organizationId), loadPublished(input.organizationId)]);
  const requestType = leaveRequestType(input.category);
  const chosen = chooseWorkflow(org, published, input.employeeId, requestType, now);
  if (chosen.status !== "FOUND") return { ok: false, message: chosen.message, steps: [] };
  const run = simulate(org, chosen.graph, { requestType, subjectEmployeeId: input.employeeId, initiatorUserId: org.employees.get(input.employeeId)?.userId ?? null, days: 1, amount: null, facts: { days: 1, leaveCategory: input.category }, asOf: now });
  const steps = run.stages.filter((s) => s.kind === "ASSIGN" || s.kind === "HOLD").map((s, i) => ({
    sequenceNumber: i + 1,
    stepLabel: `${s.stage.name} (${ACTION_LABEL[s.stage.action].toLowerCase()})`,
    assigneeKind: s.stage.selector.kind === "CAPABILITY" ? ("CAPABILITY" as const) : ("IMMEDIATE_SUPERVISOR" as const),
    assigneeDisplay: s.kind === "ASSIGN" ? s.officers.map((o) => `${o.name}${o.onBehalfOf ? ` for ${o.onBehalfOf.name}` : ""}`).join(", ") : "Nobody available now. An administrator will be told.",
    isCapabilityPool: s.stage.selector.kind === "CAPABILITY",
  }));
  return { ok: true, pipelineKind: chosen.name, pipelineCategory: input.category, pipelineSource: "org_category", terminalLabel: run.outcome === "APPROVED" ? "Approved or rejected after these stages" : "Recorded after these stages", steps };
}
