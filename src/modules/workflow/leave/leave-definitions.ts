/**
 * Leave → engine definitions (pure conversion).
 *
 * Each leave policy source (a named LeaveWorkflowProfile, or the org-wide
 * `leave.workflow` category pipelines) × category (SICK / VACATION /
 * PERSONAL / OTHER) becomes one immutable engine definition. Conversion is
 * additive: the original profile / setting rows are never changed, and a
 * changed profile produces a new definition row (content-addressed).
 */

import {
  LEAVE_CATEGORY_PIPELINE_KEYS,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeaveCategoryPipelines,
  type LeavePipelineAssigneeKind,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import type {
  WorkflowAssigneeRule,
  WorkflowDefinitionSpec,
  WorkflowDefinitionStepSpec,
} from "@/src/modules/workflow/lib/engine-types";

export const LEAVE_WORKFLOW_KEY = "leave";
export const LEAVE_SUBJECT_TYPE = "LeaveRequest";
export const LEAVE_SOURCE_PROFILE = "LEAVE_WORKFLOW_PROFILE";
export const LEAVE_SOURCE_ORG = "LEAVE_ORG_SETTING";
export const LEAVE_ORG_SOURCE_KEY = "org";

export function assigneeKindToRule(kind: LeavePipelineAssigneeKind): WorkflowAssigneeRule {
  switch (kind) {
    case "IMMEDIATE_SUPERVISOR":
      return "REPORTING_LINE";
    case "REPORTING_LINE_MANAGER":
      return "HIGHER_REPORTING_LINE";
    case "POSITION":
      return "NAMED_POSITION";
    case "CAPABILITY":
      return "CAPABILITY_POOL";
  }
}

export function pipelineToDefinitionSteps(
  pipeline: LeaveCategoryPipeline,
): WorkflowDefinitionStepSpec[] {
  return pipeline.steps.map((step, index) => ({
    sequence: index + 1,
    action: pipeline.kind,
    assigneeRule: assigneeKindToRule(step.assigneeKind),
    positionId: step.assigneeKind === "POSITION" ? (step.positionId ?? null) : null,
    capabilityCode:
      step.assigneeKind === "CAPABILITY" ? (step.capabilityCode ?? null) : null,
    label: step.label ?? null,
    reminderAfterHours: null,
    escalateAfterHours: null,
  }));
}

export function leaveDefinitionSpec(input: {
  sourceType: string;
  sourceKey: string;
  sourceName: string;
  category: LeaveCategoryPipelineKey;
  pipeline: LeaveCategoryPipeline;
}): WorkflowDefinitionSpec {
  return {
    workflowKey: LEAVE_WORKFLOW_KEY,
    name: `${input.sourceName} · ${input.category.toLowerCase()}`,
    sourceType: input.sourceType,
    sourceKey: input.sourceKey,
    category: input.category,
    kind: input.pipeline.kind,
    steps: pipelineToDefinitionSteps(input.pipeline),
  };
}

/** Every definition for one pipelines map (4 categories). */
export function leaveDefinitionSpecsForPipelines(input: {
  sourceType: string;
  sourceKey: string;
  sourceName: string;
  pipelines: LeaveCategoryPipelines;
}): WorkflowDefinitionSpec[] {
  return LEAVE_CATEGORY_PIPELINE_KEYS.map((category) =>
    leaveDefinitionSpec({
      sourceType: input.sourceType,
      sourceKey: input.sourceKey,
      sourceName: input.sourceName,
      category,
      pipeline: input.pipelines[category],
    }),
  );
}

/**
 * Canonical content (hash input): the routing-relevant parts only, so a
 * label-only rename still yields a new version but key order never does.
 */
export function definitionCanonicalContent(spec: WorkflowDefinitionSpec): string {
  return JSON.stringify({
    kind: spec.kind,
    steps: spec.steps
      .slice()
      .sort((a, b) => a.sequence - b.sequence)
      .map((s) => [
        s.sequence,
        s.action,
        s.assigneeRule,
        s.positionId ?? null,
        s.capabilityCode ?? null,
        s.label ?? null,
        s.reminderAfterHours ?? null,
        s.escalateAfterHours ?? null,
      ]),
  });
}
