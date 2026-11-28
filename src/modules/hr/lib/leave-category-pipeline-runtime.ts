/**
 * Pure helpers for category-pipeline leave runtime (create / ack / decide).
 * Keep free of Prisma — unit-tested status machine + step sequencing.
 */

import {
  parseLeaveCategoryPipelineSnapshot,
  type LeaveCategoryPipelineSnapshot,
  type LeaveCategoryPipelineStep,
  type LeavePipelineKind,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";
import type {
  LeaveDecision,
  LeaveDecisionOutcome,
} from "@/src/modules/hr/lib/leave-decision-outcome";

export type LeaveCategoryApproveAdvanceOutcome = {
  kind: "advance_to_next";
  requestStatus: "PENDING_APPROVAL";
  nextStepNumber: number;
  nextStep: LeaveCategoryPipelineStep;
};

export type LeaveCategoryPipelineDecisionOutcome =
  | LeaveDecisionOutcome
  | LeaveCategoryApproveAdvanceOutcome;

/**
 * Sequential APPROVE pipeline decisions.
 * - Reject always finalizes (caller must require a reason).
 * - leave.manage may finalize early (HR override).
 * - Otherwise advance until the last configured step, then APPROVED.
 */
export function resolveCategoryApproveDecisionOutcome(input: {
  decision: LeaveDecision;
  stepNumber: number;
  steps: LeaveCategoryPipelineStep[];
  canManageLeave: boolean;
}): LeaveCategoryPipelineDecisionOutcome {
  if (input.decision === "REJECT") {
    return {
      kind: "finalize",
      requestStatus: "REJECTED",
      applyBalance: "release",
    };
  }

  const totalSteps = input.steps.length;
  if (totalSteps === 0) {
    return {
      kind: "finalize",
      requestStatus: "APPROVED",
      applyBalance: "approve",
    };
  }

  const isLastStep = input.stepNumber >= totalSteps;

  if (!isLastStep && input.canManageLeave) {
    return {
      kind: "finalize",
      requestStatus: "APPROVED",
      applyBalance: "approve",
    };
  }

  if (!isLastStep) {
    const nextStep = input.steps[input.stepNumber];
    if (!nextStep) {
      return {
        kind: "finalize",
        requestStatus: "APPROVED",
        applyBalance: "approve",
      };
    }

    return {
      kind: "advance_to_next",
      requestStatus: "PENDING_APPROVAL",
      nextStepNumber: input.stepNumber + 1,
      nextStep,
    };
  }

  return {
    kind: "finalize",
    requestStatus: "APPROVED",
    applyBalance: "approve",
  };
}

/** After the last acknowledgement on an ACKNOWLEDGE pipeline. */
export function resolveCategoryAcknowledgeTerminal(): {
  requestStatus: "RECEIVED";
  applyBalance: "approve";
} {
  return {
    requestStatus: "RECEIVED",
    applyBalance: "approve",
  };
}

export function leaveRequestUsesCategoryPipeline(
  snapshot: unknown,
): snapshot is LeaveCategoryPipelineSnapshot {
  return parseLeaveCategoryPipelineSnapshot(snapshot) !== null;
}

export function categoryPipelineKindFromSnapshot(
  snapshot: unknown,
): LeavePipelineKind | null {
  return parseLeaveCategoryPipelineSnapshot(snapshot)?.kind ?? null;
}

export function isLeaveReceivedStatus(status: string): boolean {
  return status === "RECEIVED";
}

/** Terminal statuses that consume leave dates (block overlaps). */
export function isLeaveOverlapBlockingStatus(status: string): boolean {
  return (
    status === "SUBMITTED" ||
    status === "AWAITING_ACKNOWLEDGEMENT" ||
    status === "PENDING_APPROVAL" ||
    status === "MANAGER_APPROVED" ||
    status === "APPROVED" ||
    status === "RECEIVED"
  );
}
