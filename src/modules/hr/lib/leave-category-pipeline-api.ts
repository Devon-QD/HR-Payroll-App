/**
 * Client-safe public surface for leave category pipeline **policy types**.
 *
 * Storage: DomainSetting `leave.workflow` (`LEAVE_WORKFLOW_SETTING_CODE`).
 * Server get/save: `@/src/modules/hr/data/leave-category-pipeline-server`
 * (`getLeaveCategoryPipelines`, `saveLeaveCategoryPipelines`, …).
 */

export {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  LEAVE_CATEGORY_PIPELINE_KEYS,
  LEAVE_MANAGE_CAPABILITY_CODE,
  LEAVE_PIPELINE_ASSIGNEE_KINDS,
  LEAVE_PIPELINE_KINDS,
  cloneLeaveCategoryPipeline,
  cloneLeaveCategoryPipelines,
  defaultLeaveCategoryPipelines,
  getPipelineForCategory,
  isLeaveCategoryPipelineKey,
  isLeavePipelineAssigneeKind,
  isLeavePipelineKind,
  leaveCategoryPipelineGuidance,
  leaveCategoryPipelineKeyLabel,
  leaveCategoryPipelinePreviewLine,
  leavePipelineAssigneeKindLabel,
  leavePipelineKindLabel,
  leavePipelineTerminalForKind,
  leaveTypeUsesPipelineLabel,
  leaveWorkflowValueHasCategoryPipelines,
  migrateLegacyLeaveWorkflowToCategoryPipelines,
  migrateLegacyModeToPipeline,
  parseLeaveCategoryPipeline,
  parseLeaveCategoryPipelineSnapshot,
  parseLeaveCategoryPipelines,
  resolveLeaveCategoryPipelineKey,
  resolveLeaveCategoryPipelinesFromSettings,
  snapshotLeaveCategoryPipeline,
  validateLeaveCategoryPipelines,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelineSnapshot,
  type LeaveCategoryPipelineStep,
  type LeaveCategoryPipelines,
  type LeavePipelineAssigneeKind,
  type LeavePipelineKind,
  type LeavePipelineTerminal,
} from "@/src/modules/hr/lib/leave-category-pipeline";

export {
  DEFAULT_LEAVE_WORKFLOW_SETTINGS,
  LEAVE_WORKFLOW_SETTING_CODE,
  parseLeaveWorkflowSettings,
  toLeaveWorkflowSettingValue,
  type LeaveWorkflowSettingValue,
  type LeaveWorkflowSettings,
} from "@/src/modules/hr/lib/leave-workflow-settings";
