import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { describeConfig, EDITABLE_PROCESSES } from "@/src/modules/approvals/lib/editable-policies";
import { loadCheckFacts, readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { getLeaveForfeitureSettings } from "@/src/modules/hr/data/get-leave-forfeiture-settings";
import { getLeaveWorkflowSettings } from "@/src/modules/hr/data/get-leave-workflow-settings";
import { getWorkflowPositionOptions } from "@/src/modules/hr/data/get-workflow-position-options";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

export async function getLeaveWorkflowSettingsPageData() {
  await requireLeaveManageAccess();
  const organizationId = (await getCurrentUser())?.organizationId;
  if (!organizationId) {
    throw new Error("We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.");
  }

  const leave = EDITABLE_PROCESSES.filter((process) => process.type === "leave");
  const [settings, forfeitureSettings, positions, engine, facts, configs] = await Promise.all([
    getLeaveWorkflowSettings(organizationId),
    getLeaveForfeitureSettings(organizationId),
    getWorkflowPositionOptions(organizationId),
    getWorkflowEngineSettings(organizationId),
    loadCheckFacts(organizationId),
    Promise.all(leave.map((process) => readLiveConfig(organizationId, process))),
  ]);

  return {
    settings,
    forfeitureSettings,
    positions,
    /** New leave follows the published workflows instead of the routes below. */
    decidedInStudio: engine.leaveMode === "GOVERNANCE",
    routes: leave.map((process, index) => ({
      key: process.key,
      name: process.name,
      href: `/settings/approvals/${process.key.replace(":", "-")}`,
      steps: describeConfig(configs[index]!, facts).map((line) => line.replace(/^\d+\. /, "")),
    })),
  };
}

export type LeaveWorkflowSettingsPageData = Awaited<
  ReturnType<typeof getLeaveWorkflowSettingsPageData>
>;
