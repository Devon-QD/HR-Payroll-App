import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { baseFacts } from "@/src/modules/governance/lib/facts";
import { ACTION_LABEL } from "@/src/modules/governance/lib/model";
import { simulate } from "@/src/modules/governance/lib/plan";
import { loadForRoutes } from "@/src/modules/governance/services/impact";
import { chooseWorkflow } from "@/src/modules/governance/services/templates";
import type { LeaveRequestRoutePreview } from "@/src/modules/hr/actions/preview-leave-request-route";
import type { LeaveCategoryPipelineKey } from "@/src/modules/hr/lib/leave-category-pipeline";

/** The route shown on the leave form, worked out by the live resolver. */
export async function previewGovernedLeave(input: { organizationId: string; employeeId: string; category: LeaveCategoryPipelineKey; leaveTypeId?: string | null; days?: number | null }): Promise<LeaveRequestRoutePreview> {
  const now = new Date();
  const { org, published } = await loadForRoutes(input.organizationId);
  const requestType = leaveRequestType(input.category, input.leaveTypeId);
  const chosen = chooseWorkflow(org, published, input.employeeId, requestType, now);
  if (chosen.status !== "FOUND") return { ok: false, message: chosen.message, steps: [] };
  const known = { requestType, subjectEmployeeId: input.employeeId, initiatorUserId: org.employees.get(input.employeeId)?.userId ?? null, days: input.days ?? 1, amount: null, asOf: now };
  const run = simulate(org, chosen.graph, { ...known, facts: { ...baseFacts(org, known), leaveCategory: input.category } });
  const steps = run.stages.filter((s) => s.kind === "ASSIGN" || s.kind === "HOLD").map((s, i) => ({
    sequenceNumber: i + 1,
    stepLabel: `${s.stage.name} (${ACTION_LABEL[s.stage.action].toLowerCase()})`,
    assigneeKind: s.stage.selector.kind === "CAPABILITY" ? ("CAPABILITY" as const) : ("IMMEDIATE_SUPERVISOR" as const),
    assigneeDisplay: s.kind === "ASSIGN" ? s.officers.map((o) => `${o.name}${o.onBehalfOf ? ` for ${o.onBehalfOf.name}` : ""}`).join(", ") : "Nobody available now. An administrator will be told.",
    isCapabilityPool: s.stage.selector.kind === "CAPABILITY",
  }));
  return { ok: true, pipelineKind: chosen.name, pipelineCategory: input.category, pipelineSource: "org_category", terminalLabel: run.outcome === "APPROVED" ? "Approved or rejected after these stages" : "Recorded after these stages", steps };
}
