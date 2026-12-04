import { describe, expect, it } from "vitest";

import {
  checkConfig,
  compareConfigs,
  describeConfig,
  editableProcess,
  parseConfig,
  sameConfig,
  type CheckFacts,
  type LeaveConfig,
} from "@/src/modules/approvals/lib/editable-policies";

const facts: CheckFacts = {
  positions: { gm: { title: "General Manager", holderName: "Alex" }, vacant: { title: "Deputy", holderName: null } },
  holders: { "leave.manage": 2, "payroll.manage": 1 },
};
const leave = editableProcess("leave:vacation")!;

const vacation: LeaveConfig = {
  type: "leave",
  kind: "APPROVE",
  steps: [
    { assigneeKind: "IMMEDIATE_SUPERVISOR", label: "Supervisor" },
    { assigneeKind: "CAPABILITY", capabilityCode: "leave.manage", label: "HR" },
  ],
};

describe("parsing routes", () => {
  it("accepts a valid leave route and drops fields that do not apply", () => {
    const parsed = parseConfig(leave, {
      kind: "APPROVE",
      steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR", capabilityCode: "x", positionId: "y" }],
    });
    expect(parsed).toEqual({ type: "leave", kind: "APPROVE", steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR", capabilityCode: null, positionId: null, label: null }] });
  });

  it("rejects malformed routes", () => {
    expect(parseConfig(leave, { kind: "MAYBE", steps: [] })).toBeNull();
    expect(parseConfig(leave, { kind: "APPROVE", steps: [{ assigneeKind: "BOSS" }] })).toBeNull();
    expect(parseConfig(editableProcess("contract:employment")!, { mode: "OTHER" })).toBeNull();
  });

  it("reads contract and expense routes", () => {
    expect(parseConfig(editableProcess("contract:employment")!, { mode: "FINAL_APPROVER_POSITION", finalApproverPositionId: "gm" })).toEqual({
      type: "contract",
      mode: "FINAL_APPROVER_POSITION",
      finalApproverPositionId: "gm",
      requireDualSignature: true,
    });
    expect(parseConfig(editableProcess("expense:claim")!, { approver: { assigneeKind: "IMMEDIATE_SUPERVISOR" } })?.type).toBe("expense");
  });
});

describe("checks before going live", () => {
  it("passes a normal route", () => {
    expect(checkConfig(vacation, facts)).toEqual({ errors: [], warnings: [] });
  });

  it("blocks empty routes, missing permissions and removed positions", () => {
    expect(checkConfig({ ...vacation, steps: [] }, facts).errors[0]).toMatch(/at least one step/);
    expect(checkConfig({ ...vacation, steps: [{ assigneeKind: "CAPABILITY", capabilityCode: "nobody.has" }] }, facts).errors[0]).toMatch(/nobody active/);
    expect(checkConfig({ ...vacation, steps: [{ assigneeKind: "POSITION", positionId: "gone" }] }, facts).errors[0]).toMatch(/no longer exists/);
  });

  it("warns about vacant positions, repeated steps and skipping the manager", () => {
    const warnings = checkConfig(
      {
        ...vacation,
        steps: [
          { assigneeKind: "CAPABILITY", capabilityCode: "leave.manage" },
          { assigneeKind: "CAPABILITY", capabilityCode: "leave.manage" },
          { assigneeKind: "POSITION", positionId: "vacant" },
        ],
      },
      facts,
    ).warnings.join(" ");
    expect(warnings).toMatch(/Deputy is vacant/);
    expect(warnings).toMatch(/same people/);
    expect(warnings).toMatch(/skips the person's manager/);
  });

  it("needs a final approver position for contracts that wait for one", () => {
    expect(checkConfig({ type: "contract", mode: "FINAL_APPROVER_POSITION", finalApproverPositionId: null, requireDualSignature: true }, facts).errors).toHaveLength(1);
    expect(checkConfig({ type: "contract", mode: "PEOPLE_MANAGE_AUTO", finalApproverPositionId: "gm", requireDualSignature: true }, facts).errors).toEqual([]);
  });
});

describe("describing and comparing", () => {
  it("describes the route in order", () => {
    expect(describeConfig(vacation, facts)).toEqual(["1. Supervisor approves", "2. HR verifies"]);
    expect(describeConfig({ type: "contract", mode: "FINAL_APPROVER_POSITION", finalApproverPositionId: "gm", requireDualSignature: false }, facts)).toEqual([
      "1. HR prepares and submits",
      "2. General Manager approves",
      "3. Employee signs",
    ]);
  });

  it("lists what changed between versions", () => {
    const next: LeaveConfig = { ...vacation, steps: [...vacation.steps, { assigneeKind: "POSITION", positionId: "gm" }] };
    expect(compareConfigs(vacation, next, facts)).toEqual(['Added "3. General Manager verifies".']);
    expect(compareConfigs(vacation, vacation, facts)).toEqual(["No change to the route."]);
    expect(sameConfig(vacation, { ...vacation })).toBe(true);
    // Missing and empty fields compare equal (as stored vs as edited).
    expect(
      sameConfig(
        { type: "leave", kind: "APPROVE", steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR" }] },
        { type: "leave", kind: "APPROVE", steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR", capabilityCode: null, positionId: null, label: "" }] },
      ),
    ).toBe(true);
  });
});
