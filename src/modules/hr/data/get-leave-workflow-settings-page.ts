import { getPermissionOptions } from "@/src/modules/admin/data/get-access-administration";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { loadLeaveCategoryPipelines } from "@/src/modules/hr/data/leave-category-pipeline-server";
import { getLeaveForfeitureSettings } from "@/src/modules/hr/data/get-leave-forfeiture-settings";
import { listLeaveWorkflowProfiles } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { getLeaveWorkflowSettings } from "@/src/modules/hr/data/get-leave-workflow-settings";
import { getWorkflowPositionOptions } from "@/src/modules/hr/data/get-workflow-position-options";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { LEAVE_MANAGE_CAPABILITY_CODE } from "@/src/modules/hr/lib/leave-category-pipeline-api";

const CAPABILITY_MODULE_KEYS = new Set(["leave", "people", "hr"]);

export async function getLeaveWorkflowSettingsPageData() {
  await requireLeaveManageAccess();

  const [user, chrome] = await Promise.all([
    getCurrentUser(),
    getApplicationChrome(),
  ]);

  const organizationId = user?.organizationId;
  if (!organizationId) {
    throw new Error("No organization is configured for the current user.");
  }

  const [
    settings,
    forfeitureSettings,
    positions,
    pipelineLoad,
    permissions,
    leaveWorkflowProfiles,
  ] = await Promise.all([
    getLeaveWorkflowSettings(organizationId),
    getLeaveForfeitureSettings(organizationId),
    getWorkflowPositionOptions(organizationId),
    loadLeaveCategoryPipelines(organizationId),
    getPermissionOptions(),
    listLeaveWorkflowProfiles(organizationId),
  ]);

  const capabilities = permissions
    .filter(
      (permission) =>
        CAPABILITY_MODULE_KEYS.has(permission.moduleKey) ||
        permission.code.startsWith("leave.") ||
        permission.code.startsWith("people."),
    )
    .map((permission) => ({
      code: permission.code,
      name: permission.name,
    }));

  if (
    !capabilities.some(
      (capability) => capability.code === LEAVE_MANAGE_CAPABILITY_CODE,
    )
  ) {
    capabilities.unshift({
      code: LEAVE_MANAGE_CAPABILITY_CODE,
      name: "Leave managers",
    });
  }

  return {
    organizationName: chrome.organizationName,
    settings,
    forfeitureSettings,
    positions,
    categoryPipelines: pipelineLoad.pipelines,
    pipelinesSource: pipelineLoad.source,
    capabilities,
    leaveWorkflowProfiles,
  };
}

export type LeaveWorkflowSettingsPageData = Awaited<
  ReturnType<typeof getLeaveWorkflowSettingsPageData>
>;
