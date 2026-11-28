import { describe, expect, it } from "vitest";

import {
  DEFAULT_LEAVE_CATEGORY_PIPELINES,
  snapshotLeaveCategoryPipeline,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";
import {
  categoryPipelineKindFromSnapshot,
  isLeaveOverlapBlockingStatus,
  isLeaveReceivedStatus,
  leaveRequestUsesCategoryPipeline,
  resolveCategoryAcknowledgeTerminal,
  resolveCategoryApproveDecisionOutcome,
} from "@/src/modules/hr/lib/leave-category-pipeline-runtime";

describe("sick ACK pipeline → RECEIVED", () => {
  it("maps final acknowledgement to RECEIVED with LEAVE_TAKEN balance apply", () => {
    const sick = DEFAULT_LEAVE_CATEGORY_PIPELINES.SICK;
    expect(sick.kind).toBe("ACKNOWLEDGE");
    expect(resolveCategoryAcknowledgeTerminal()).toEqual({
      requestStatus: "RECEIVED",
      applyBalance: "approve",
    });

    const snapshot = snapshotLeaveCategoryPipeline({
      category: "SICK",
      pipeline: sick,
    });
    expect(categoryPipelineKindFromSnapshot(snapshot)).toBe("ACKNOWLEDGE");
    expect(snapshot.terminal).toBe("RECEIVED");
  });
});

describe("vacation APPROVE pipeline deny-with-reason", () => {
  const vacationSteps = DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION.steps;

  it("rejects with release (action requires a decision comment)", () => {
    expect(DEFAULT_LEAVE_CATEGORY_PIPELINES.VACATION.kind).toBe("APPROVE");
    expect(
      resolveCategoryApproveDecisionOutcome({
        decision: "REJECT",
        stepNumber: 1,
        steps: vacationSteps,
        canManageLeave: false,
      }),
    ).toEqual({
      kind: "finalize",
      requestStatus: "REJECTED",
      applyBalance: "release",
    });

    // Mid-pipeline reject also releases reserved days.
    expect(
      resolveCategoryApproveDecisionOutcome({
        decision: "REJECT",
        stepNumber: 2,
        steps: vacationSteps,
        canManageLeave: false,
      }),
    ).toEqual({
      kind: "finalize",
      requestStatus: "REJECTED",
      applyBalance: "release",
    });
  });

  it("advances sequential approve to the next pipeline step", () => {
    expect(
      resolveCategoryApproveDecisionOutcome({
        decision: "APPROVE",
        stepNumber: 1,
        steps: vacationSteps,
        canManageLeave: false,
      }),
    ).toEqual({
      kind: "advance_to_next",
      requestStatus: "PENDING_APPROVAL",
      nextStepNumber: 2,
      nextStep: vacationSteps[1],
    });
  });

  it("finalizes on the last approve step", () => {
    expect(
      resolveCategoryApproveDecisionOutcome({
        decision: "APPROVE",
        stepNumber: 2,
        steps: vacationSteps,
        canManageLeave: false,
      }),
    ).toEqual({
      kind: "finalize",
      requestStatus: "APPROVED",
      applyBalance: "approve",
    });
  });

  it("lets leave.manage finalize early (HR override)", () => {
    expect(
      resolveCategoryApproveDecisionOutcome({
        decision: "APPROVE",
        stepNumber: 1,
        steps: vacationSteps,
        canManageLeave: true,
      }),
    ).toEqual({
      kind: "finalize",
      requestStatus: "APPROVED",
      applyBalance: "approve",
    });
  });
});

describe("pipeline snapshot helpers", () => {
  it("recognizes a frozen category pipeline snapshot", () => {
    const snapshot = snapshotLeaveCategoryPipeline({
      category: "SICK",
      pipeline: DEFAULT_LEAVE_CATEGORY_PIPELINES.SICK,
      capturedAt: "2026-11-27T00:00:00.000Z",
    });

    expect(leaveRequestUsesCategoryPipeline(snapshot)).toBe(true);
    expect(categoryPipelineKindFromSnapshot(snapshot)).toBe("ACKNOWLEDGE");
    expect(leaveRequestUsesCategoryPipeline(null)).toBe(false);
  });
});

describe("status helpers", () => {
  it("treats RECEIVED as terminal success and overlap-blocking", () => {
    expect(isLeaveReceivedStatus("RECEIVED")).toBe(true);
    expect(isLeaveOverlapBlockingStatus("RECEIVED")).toBe(true);
    expect(isLeaveOverlapBlockingStatus("APPROVED")).toBe(true);
    expect(isLeaveOverlapBlockingStatus("REJECTED")).toBe(false);
  });
});
