import { describe, expect, it } from "vitest";

import { canAcknowledgeLeaveRequest } from "@/src/modules/hr/lib/leave-reporting-line";
import {
  isDirectStepAuthority,
  poolCapabilityForStep,
  resolveStepActorAuthority,
  validateOverrideReason,
} from "@/src/modules/hr/lib/workflow-step-authority";

describe("resolveStepActorAuthority", () => {
  it("lets the assigned approver act directly", () => {
    expect(
      resolveStepActorAuthority({
        assigneeUserId: "u1",
        actorUserId: "u1",
        actorPermissions: [],
      }),
    ).toBe("assigned");
  });

  it("treats an unassigned HR step as a pool, not an override", () => {
    expect(
      resolveStepActorAuthority({
        assigneeUserId: null,
        actorUserId: "hr",
        actorPermissions: ["leave.manage"],
      }),
    ).toBe("pool");
  });

  it("uses the configured pipeline capability for pool steps", () => {
    expect(
      resolveStepActorAuthority({
        assigneeUserId: null,
        actorUserId: "clerk",
        actorPermissions: ["leave.approve"],
        poolCapabilityCode: "leave.approve",
      }),
    ).toBe("pool");
  });

  it("classifies acting on another person's step as an override", () => {
    const authority = resolveStepActorAuthority({
      assigneeUserId: "manager",
      actorUserId: "admin",
      actorPermissions: ["leave.manage", "administration.manage"],
    });
    expect(authority).toBe("override");
    expect(isDirectStepAuthority(authority)).toBe(false);
  });

  it("gives a system administrator without leave.manage no authority", () => {
    expect(
      resolveStepActorAuthority({
        assigneeUserId: "manager",
        actorUserId: "admin",
        actorPermissions: ["administration.manage", "identity.role.manage"],
      }),
    ).toBe("none");
  });

  it("does not let leave.approve override another approver", () => {
    expect(
      resolveStepActorAuthority({
        assigneeUserId: "manager",
        actorUserId: "other",
        actorPermissions: ["leave.approve"],
      }),
    ).toBe("none");
  });
});

describe("validateOverrideReason", () => {
  it("requires a meaningful reason", () => {
    expect(validateOverrideReason(null)).toMatch(/reason/);
    expect(validateOverrideReason("   ok  ")).toMatch(/reason/);
    expect(
      validateOverrideReason("Manager on extended sick leave; HR confirms."),
    ).toBeNull();
  });
});

describe("poolCapabilityForStep", () => {
  it("reads CAPABILITY steps from the pipeline snapshot", () => {
    expect(
      poolCapabilityForStep({
        stepNumber: 2,
        pipelineSteps: [
          { assigneeKind: "IMMEDIATE_SUPERVISOR" },
          { assigneeKind: "CAPABILITY", capabilityCode: "leave.approve" },
        ],
      }),
    ).toBe("leave.approve");
    expect(poolCapabilityForStep({ stepNumber: 2 })).toBe("leave.manage");
  });
});

describe("canAcknowledgeLeaveRequest with leave.manage", () => {
  it("prefers the actor's own step over the first pending one", () => {
    expect(
      canAcknowledgeLeaveRequest({
        acknowledgements: [
          { sequenceNumber: 1, status: "PENDING", acknowledgerUserId: "u1" },
          { sequenceNumber: 2, status: "PENDING", acknowledgerUserId: "hr" },
        ],
        actorUserId: "hr",
        ackOrder: "ANY",
        canManageLeave: true,
      }),
    ).toEqual({ ok: true, targetSequence: 2 });
  });

  it("falls back to the first pending step for override classification", () => {
    expect(
      canAcknowledgeLeaveRequest({
        acknowledgements: [
          { sequenceNumber: 1, status: "PENDING", acknowledgerUserId: "u1" },
        ],
        actorUserId: "hr",
        ackOrder: "SEQUENTIAL",
        canManageLeave: true,
      }),
    ).toEqual({ ok: true, targetSequence: 1 });
  });
});
