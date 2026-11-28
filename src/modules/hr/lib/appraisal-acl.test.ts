import { describe, expect, it } from "vitest";

import {
  canAcknowledgePerformanceAppraisal,
  canCancelPerformanceAppraisal,
  canCompletePerformanceAppraisal,
  canReviewPerformanceAppraisal,
  canSubmitPerformanceAppraisal,
  type AppraisalAclActor,
} from "@/src/modules/hr/lib/appraisal-acl";

function actor(options: {
  permissions: string[];
  employeeId?: string | null;
}): AppraisalAclActor {
  const set = new Set(options.permissions);
  return {
    userId: "user-1",
    employeeId: options.employeeId ?? null,
    can: (...codes: string[]) => codes.some((code) => set.has(code)),
  };
}

describe("canAcknowledgePerformanceAppraisal", () => {
  it("allows the subject employee with view_own after supervisor review", () => {
    expect(
      canAcknowledgePerformanceAppraisal({
        actor: actor({
          permissions: ["people.profile.view_own"],
          employeeId: "emp-1",
        }),
        appraisalEmployeeId: "emp-1",
        status: "SUPERVISOR_REVIEWED",
      }),
    ).toBe(true);
  });

  it("denies ESS ack for another employee", () => {
    expect(
      canAcknowledgePerformanceAppraisal({
        actor: actor({
          permissions: ["people.profile.view_own"],
          employeeId: "emp-2",
        }),
        appraisalEmployeeId: "emp-1",
        status: "SUPERVISOR_REVIEWED",
      }),
    ).toBe(false);
  });

  it("denies ESS ack without view_own even when linked", () => {
    expect(
      canAcknowledgePerformanceAppraisal({
        actor: actor({
          permissions: ["leave.request"],
          employeeId: "emp-1",
        }),
        appraisalEmployeeId: "emp-1",
        status: "SUPERVISOR_REVIEWED",
      }),
    ).toBe(false);
  });

  it("denies ESS ack before supervisor review", () => {
    expect(
      canAcknowledgePerformanceAppraisal({
        actor: actor({
          permissions: ["people.profile.view_own"],
          employeeId: "emp-1",
        }),
        appraisalEmployeeId: "emp-1",
        status: "SUBMITTED",
      }),
    ).toBe(false);
  });

  it("allows HR people.manage to acknowledge on behalf", () => {
    expect(
      canAcknowledgePerformanceAppraisal({
        actor: actor({
          permissions: ["people.manage"],
          employeeId: null,
        }),
        appraisalEmployeeId: "emp-1",
        status: "SUPERVISOR_REVIEWED",
      }),
    ).toBe(true);
  });
});

describe("canSubmitPerformanceAppraisal", () => {
  it("allows the subject employee to submit draft appraisals", () => {
    expect(
      canSubmitPerformanceAppraisal({
        actor: actor({
          permissions: ["people.profile.view_own"],
          employeeId: "emp-1",
        }),
        appraisalEmployeeId: "emp-1",
        status: "DRAFT",
      }),
    ).toBe(true);
  });

  it("denies employee submit for other people", () => {
    expect(
      canSubmitPerformanceAppraisal({
        actor: actor({
          permissions: ["people.profile.view_own"],
          employeeId: "emp-2",
        }),
        appraisalEmployeeId: "emp-1",
        status: "IN_PROGRESS",
      }),
    ).toBe(false);
  });
});

describe("HR-only transitions", () => {
  it("keeps review / complete / cancel on people.manage", () => {
    const ess = actor({
      permissions: ["people.profile.view_own"],
      employeeId: "emp-1",
    });
    const hr = actor({ permissions: ["people.manage"] });

    expect(
      canReviewPerformanceAppraisal({ actor: ess, status: "SUBMITTED" }),
    ).toBe(false);
    expect(
      canReviewPerformanceAppraisal({ actor: hr, status: "SUBMITTED" }),
    ).toBe(true);

    expect(
      canCompletePerformanceAppraisal({
        actor: ess,
        status: "EMPLOYEE_ACKNOWLEDGED",
      }),
    ).toBe(false);
    expect(
      canCompletePerformanceAppraisal({
        actor: hr,
        status: "EMPLOYEE_ACKNOWLEDGED",
      }),
    ).toBe(true);

    expect(
      canCancelPerformanceAppraisal({ actor: ess, status: "DRAFT" }),
    ).toBe(false);
    expect(
      canCancelPerformanceAppraisal({ actor: hr, status: "DRAFT" }),
    ).toBe(true);
  });
});
