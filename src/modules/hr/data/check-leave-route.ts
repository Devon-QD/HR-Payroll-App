import { leaveRequestType } from "@/src/modules/governance/lib/contexts";
import { simulateRequest } from "@/src/modules/governance/services/impact";
import { snapshotLeaveCategoryPipelineForEmployee } from "@/src/modules/hr/data/leave-category-pipeline-server";
import { resolveLeaveCategoryPipelineAssignees } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import type { LeaveCategoryPipelineKey } from "@/src/modules/hr/lib/leave-category-pipeline";
import { getWorkflowEngineSettings, resolveLeaveEngineRoute } from "@/src/modules/workflow/services/leave-workflow-engine";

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
    const route = await simulateRequest(input.organizationId, {
      employeeId: input.employeeId,
      requestType: leaveRequestType(input.category),
      days: 1,
    });
    return route.message ?? (route.held ? "Nobody is available to sign one of the stages." : null);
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
