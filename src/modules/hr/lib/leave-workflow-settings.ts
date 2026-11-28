/**
 * Org-scoped leave approval workflow settings (DomainSetting `leave.workflow`).
 *
 * Legacy single-mode fields (`mode`, `finalApproverPositionId`, …) remain for
 * backwards compatibility. Prefer per-category pipelines via
 * `categoryPipelines` / `leave-category-pipeline.ts` for new runtime + UI.
 *
 * Keep this module free of Node / Prisma client imports — it is used from client components.
 */

import {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  defaultLeaveCategoryPipelines,
  leaveWorkflowValueHasCategoryPipelines,
  migrateLegacyLeaveWorkflowToCategoryPipelines,
  parseLeaveCategoryPipelines,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline";

export const LEAVE_WORKFLOW_SETTING_CODE = "leave.workflow";

export const LEAVE_WORKFLOW_MODES = [
  "MANAGER_THEN_HR",
  "DIRECT_MANAGER",
  "REPORTING_LINE_ACK_THEN_FINAL",
  "FINAL_ONLY",
  "MANAGER_THEN_FINAL",
] as const;

export type LeaveWorkflowMode = (typeof LEAVE_WORKFLOW_MODES)[number];

export type LeaveAckOrder = "ANY" | "SEQUENTIAL";

export type LeaveWorkflowSettings = {
  mode: LeaveWorkflowMode;
  /** Position id of the final leave approver (e.g. General Manager). */
  finalApproverPositionId: string | null;
  /** When true, final approver cannot act until all acks are done. */
  requireAllAcksBeforeFinal: boolean;
  /**
   * ANY: all assigned people may acknowledge in any order; final waits for all.
   * SEQUENTIAL: only the next pending sequence may acknowledge.
   */
  ackOrder: LeaveAckOrder;
  /**
   * Per LeaveTypeCategory pipelines (SICK / VACATION / PERSONAL / OTHER).
   * Always populated by parse (from stored JSON, legacy migrate, or product defaults).
   */
  categoryPipelines: LeaveCategoryPipelines;
  /**
   * How categoryPipelines were obtained for this parse.
   * - stored: DomainSetting already had categoryPipelines
   * - migrated: synthesized from legacy mode for existing orgs
   * - default: no usable setting value (product defaults)
   */
  categoryPipelinesSource: "stored" | "migrated" | "default";
};

export const DEFAULT_LEAVE_WORKFLOW_SETTINGS: LeaveWorkflowSettings = {
  mode: "MANAGER_THEN_HR",
  finalApproverPositionId: null,
  requireAllAcksBeforeFinal: true,
  ackOrder: "ANY",
  categoryPipelines: defaultLeaveCategoryPipelines(),
  categoryPipelinesSource: "default",
};

const MODE_SET = new Set<string>(LEAVE_WORKFLOW_MODES);

export function isLeaveWorkflowMode(value: unknown): value is LeaveWorkflowMode {
  return typeof value === "string" && MODE_SET.has(value);
}

/**
 * DomainSetting `value` shape written on save (legacy fields + pipelines).
 * Omits parse-only `categoryPipelinesSource`.
 */
export type LeaveWorkflowSettingValue = {
  mode: LeaveWorkflowMode;
  finalApproverPositionId: string | null;
  requireAllAcksBeforeFinal: boolean;
  ackOrder: LeaveAckOrder;
  categoryPipelines: LeaveCategoryPipelines;
};

export function toLeaveWorkflowSettingValue(
  settings: LeaveWorkflowSettings,
): LeaveWorkflowSettingValue {
  return {
    mode: settings.mode,
    finalApproverPositionId: settings.finalApproverPositionId,
    requireAllAcksBeforeFinal: settings.requireAllAcksBeforeFinal,
    ackOrder: settings.ackOrder,
    categoryPipelines: settings.categoryPipelines,
  };
}

export function parseLeaveWorkflowSettings(
  value: unknown,
): LeaveWorkflowSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ...DEFAULT_LEAVE_WORKFLOW_SETTINGS,
      categoryPipelines: parseLeaveCategoryPipelines(
        null,
        DEFAULT_LEAVE_CATEGORY_PIPELINES,
      ),
      categoryPipelinesSource: "default",
    };
  }

  const record = value as Record<string, unknown>;
  const mode = isLeaveWorkflowMode(record.mode)
    ? record.mode
    : DEFAULT_LEAVE_WORKFLOW_SETTINGS.mode;

  const finalApproverPositionId =
    typeof record.finalApproverPositionId === "string" &&
    record.finalApproverPositionId.trim().length > 0
      ? record.finalApproverPositionId.trim()
      : null;

  const requireAllAcksBeforeFinal =
    typeof record.requireAllAcksBeforeFinal === "boolean"
      ? record.requireAllAcksBeforeFinal
      : DEFAULT_LEAVE_WORKFLOW_SETTINGS.requireAllAcksBeforeFinal;

  const ackOrder =
    record.ackOrder === "SEQUENTIAL" || record.ackOrder === "ANY"
      ? record.ackOrder
      : DEFAULT_LEAVE_WORKFLOW_SETTINGS.ackOrder;

  const hasStoredPipelines = leaveWorkflowValueHasCategoryPipelines(value);

  const categoryPipelines = hasStoredPipelines
    ? parseLeaveCategoryPipelines(
        record.categoryPipelines,
        DEFAULT_LEAVE_CATEGORY_PIPELINES,
      )
    : migrateLegacyLeaveWorkflowToCategoryPipelines({
        mode,
        finalApproverPositionId,
      });

  return {
    mode,
    finalApproverPositionId,
    requireAllAcksBeforeFinal,
    ackOrder,
    categoryPipelines,
    categoryPipelinesSource: hasStoredPipelines ? "stored" : "migrated",
  };
}

export function leaveWorkflowRequiresFinalApprover(
  mode: LeaveWorkflowMode,
): boolean {
  return (
    mode === "REPORTING_LINE_ACK_THEN_FINAL" ||
    mode === "FINAL_ONLY" ||
    mode === "MANAGER_THEN_FINAL"
  );
}

export function leaveWorkflowUsesAcknowledgements(
  mode: LeaveWorkflowMode,
): boolean {
  return mode === "REPORTING_LINE_ACK_THEN_FINAL";
}

export function leaveWorkflowModeLabel(mode: LeaveWorkflowMode): string {
  switch (mode) {
    case "MANAGER_THEN_HR":
      return "Manager then HR";
    case "DIRECT_MANAGER":
      return "Direct manager only";
    case "REPORTING_LINE_ACK_THEN_FINAL":
      return "Reporting-line acknowledgement, then final approver";
    case "FINAL_ONLY":
      return "Final approver only";
    case "MANAGER_THEN_FINAL":
      return "Manager then final approver";
    default:
      return mode;
  }
}

/** Re-exports for runtime / UI agents that import from workflow settings. */
export {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  getPipelineForCategory,
  snapshotLeaveCategoryPipeline,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelineSnapshot,
  type LeaveCategoryPipelineStep,
  type LeaveCategoryPipelines,
  type LeavePipelineAssigneeKind,
  type LeavePipelineKind,
} from "@/src/modules/hr/lib/leave-category-pipeline";
