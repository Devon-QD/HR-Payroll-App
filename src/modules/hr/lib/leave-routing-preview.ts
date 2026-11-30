/**
 * Display helpers for leave routing preview (org chart / employee pulse).
 * Pure — no Prisma.
 */

import {
  leaveCategoryPipelineKeyLabel,
  leavePipelineAssigneeKindLabel,
  leavePipelineKindLabel,
  type LeaveCategoryPipeline,
  type LeaveCategoryPipelineKey,
  type LeavePipelineAssigneeKind,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import {
  leaveWorkflowPipelineSourceLabel,
  type LeaveWorkflowPipelineSource,
} from "@/src/modules/hr/lib/leave-workflow-profile";

export type LeaveRoutingPreviewStep = {
  sequenceNumber: number;
  assigneeKind: LeavePipelineAssigneeKind;
  label: string;
  /** Resolved person or pool description. */
  actor: string;
  ok: boolean;
};

export type LeaveRoutingCategoryPreview = {
  category: LeaveCategoryPipelineKey;
  kindLabel: string;
  line: string;
  steps: LeaveRoutingPreviewStep[];
  ok: boolean;
  issue: string | null;
};

export type LeaveRoutingHolderSupervisor = {
  employeeId: string;
  employeeName: string;
  isActing: boolean;
  usedAssignmentReportingOverride: boolean;
  supervisorLabel: string;
  ok: boolean;
};

export type LeaveRoutingPreview = {
  /** Position or employee the preview was resolved for (UI staleness checks). */
  subjectKey: string;
  source: LeaveWorkflowPipelineSource;
  sourceLabel: string;
  profileName: string | null;
  appliesLabel: string;
  categories: LeaveRoutingCategoryPreview[];
  /** When previewing a multi-holder seat: effective supervisor per employee. */
  holderSupervisors?: LeaveRoutingHolderSupervisor[];
};

export function formatLeaveRoutingActor(input: {
  assigneeKind: LeavePipelineAssigneeKind;
  employeeName?: string | null;
  userName?: string | null;
  positionTitle?: string | null;
  capabilityCode?: string | null;
  isCapabilityPool?: boolean;
  unresolved?: boolean;
}): string {
  if (input.unresolved) {
    return "Unresolved";
  }

  if (input.isCapabilityPool || input.assigneeKind === "CAPABILITY") {
    const code = input.capabilityCode?.trim();
    if (code === "leave.manage") {
      return "HR (leave.manage)";
    }
    return code ? `Capability: ${code}` : "Capability holders";
  }

  const person =
    input.employeeName?.trim() ||
    input.userName?.trim() ||
    null;
  const seat = input.positionTitle?.trim() || null;

  if (person && seat) {
    return `${person} · ${seat}`;
  }
  if (person) {
    return person;
  }
  if (seat) {
    return seat;
  }

  return leavePipelineAssigneeKindLabel(input.assigneeKind);
}

export function buildLeaveRoutingCategoryPreview(input: {
  category: LeaveCategoryPipelineKey;
  pipeline: LeaveCategoryPipeline;
  steps: LeaveRoutingPreviewStep[];
  issue?: string | null;
}): LeaveRoutingCategoryPreview {
  const ok = input.steps.length > 0 && input.steps.every((step) => step.ok);
  const actors = input.steps.map((step) => step.actor);
  const line =
    actors.length > 0
      ? `${leaveCategoryPipelineKeyLabel(input.category)} → ${actors.join(" → ")}`
      : `${leaveCategoryPipelineKeyLabel(input.category)} → (no steps)`;

  return {
    category: input.category,
    kindLabel: leavePipelineKindLabel(input.pipeline.kind),
    line,
    steps: input.steps,
    ok: ok && !input.issue,
    issue: input.issue ?? null,
  };
}

export function buildLeaveRoutingPreview(input: {
  subjectKey: string;
  source: LeaveWorkflowPipelineSource;
  profileName: string | null;
  appliesLabel: string;
  categories: LeaveRoutingCategoryPreview[];
  holderSupervisors?: LeaveRoutingHolderSupervisor[];
}): LeaveRoutingPreview {
  return {
    subjectKey: input.subjectKey,
    source: input.source,
    sourceLabel: leaveWorkflowPipelineSourceLabel(input.source),
    profileName: input.profileName,
    appliesLabel: input.appliesLabel,
    categories: input.categories,
    holderSupervisors: input.holderSupervisors,
  };
}
