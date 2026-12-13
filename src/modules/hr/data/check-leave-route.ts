import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { simulateOn, simulateRequest, type RouteView } from "@/src/modules/governance/services/impact";
import { loadPublished } from "@/src/modules/governance/services/templates";
import { snapshotLeaveCategoryPipelineForEmployee } from "@/src/modules/hr/data/leave-category-pipeline-server";
import { resolveLeaveCategoryPipelineAssignees } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import type { LeaveCategoryPipelineKey } from "@/src/modules/hr/lib/leave-category-pipeline";
import { getWorkflowEngineSettings, resolveLeaveEngineRoute } from "@/src/modules/workflow/services/leave-workflow-engine";

const heldReason = (route: RouteView) => route.message ?? (route.held ? "Nobody is available to sign one of the stages." : null);

/**
 * The same for many people: the first problem with vacation or sick leave.
 * The governance engine answers for everybody from one reading. The older
 * processes read per person, so there only `joining` is asked about.
 */
export async function leaveRouteProblems(organizationId: string, people: { id: string; joining: boolean }[]): Promise<Map<string, string>> {
  const { leaveMode } = await getWorkflowEngineSettings(organizationId);
  const out = new Map<string, string>();
  const categories = ["VACATION", "SICK"] as const;
  if (leaveMode === "GOVERNANCE") {
    const [org, published] = await Promise.all([loadOrgSnapshot(organizationId), loadPublished(organizationId)]);
    for (const { id } of people) {
      for (const category of categories) {
        const problem = heldReason(simulateOn(org, published, { employeeId: id, requestType: leaveRequestType(category), days: 1 }));
        if (problem) { out.set(id, problem); break; }
      }
    }
    return out;
  }
  const joining = people.filter((p) => p.joining);
  for (let i = 0; i < joining.length; i += 5) {
    await Promise.all(joining.slice(i, i + 5).map(async ({ id }) => {
      for (const category of categories) {
        const problem = await leaveRouteProblem({ organizationId, employeeId: id, category });
        if (problem) { out.set(id, problem); break; }
      }
    }));
  }
  return out;
}

/**
 * Whether this kind of leave would reach someone today, asked of whichever
 * approval process is in use. Read-only. Null when it would; else the reason.
 */
export async function leaveRouteProblem(input: {
  organizationId: string;
  employeeId: string;
  category: LeaveCategoryPipelineKey;
}): Promise<string | null> {
  const { leaveMode } = await getWorkflowEngineSettings(input.organizationId);
  if (leaveMode === "GOVERNANCE") {
    return heldReason(await simulateRequest(input.organizationId, { employeeId: input.employeeId, requestType: leaveRequestType(input.category), days: 1 }));
  }
  if (leaveMode === "AUTHORITATIVE") {
    const { route } = await resolveLeaveEngineRoute(input);
    return route.ok ? null : route.message;
  }
  const pipeline = await snapshotLeaveCategoryPipelineForEmployee(input);
  const route = await resolveLeaveCategoryPipelineAssignees({
    employeeId: input.employeeId,
    organizationId: input.organizationId,
    steps: pipeline.snapshot.steps,
    subjectLabel: "This person",
  });
  return route.ok ? null : route.message;
}
