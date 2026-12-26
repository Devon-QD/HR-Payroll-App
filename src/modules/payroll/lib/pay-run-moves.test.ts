import { describe, expect, it } from "vitest";

import {
  APPROVED_IT_REASON,
  PREPARED_IT_REASON,
  approverNames,
  payRunMoves,
  preparedItText,
  whoDoesWhat,
  type PayRunMovesInput,
} from "@/src/modules/payroll/lib/pay-run-moves";

function input(overrides: Partial<PayRunMovesInput> = {}, viewer: Partial<PayRunMovesInput["viewer"]> = {}): PayRunMovesInput {
  return {
    status: "DRAFT",
    approvedById: null,
    preparerUserIds: ["maker"],
    twoPerson: true,
    recordDeletionAllowed: true,
    ...overrides,
    viewer: { userId: "checker", canManage: true, onApproverRoute: true, ...viewer },
  };
}

describe("who can approve", () => {
  it("lists names in words", () => {
    expect(approverNames([])).toBeNull();
    expect(approverNames(["Maya Chen", "Ben Ali"])).toBe("Maya Chen or Ben Ali");
    expect(approverNames(["A B", "C D", "E F", "G H"])).toBe("A B, C D or 2 others");
  });

  it("says so when nobody else can", () => {
    expect(preparedItText(["Maya Chen"])).toBe("You prepared this run, so Maya Chen can approve it");
    expect(preparedItText([])).toContain("nobody else can approve it yet");
  });
});

describe("who does what", () => {
  const approval = { names: ["Maya Chen"], calculatingGivesItUp: false, twoPerson: true };
  const line = (over: Partial<PayRunMovesInput>, viewer: Partial<PayRunMovesInput["viewer"]> = {}, more = {}) => {
    const all = input(over, viewer);
    return whoDoesWhat(all.status, payRunMoves(all), { ...approval, ...more });
  };
  it("tells the preparer who approves, and that someone else posts", () => {
    expect(line({}, { userId: "maker" })).toBe("You prepared this run, so Maya Chen can approve it. After that, a different payroll officer posts it.");
    expect(line({}, { userId: "maker" }, { names: [] })).toBe("You prepared this run, and nobody else can approve it yet. Choose who can in Settings, Approval routes.");
  });
  it("tells an approver, and warns what calculating would cost", () => {
    expect(line({}, {}, { calculatingGivesItUp: true })).toContain("If you calculate it yourself, you can no longer approve it.");
    expect(line({ twoPerson: false }, {}, { twoPerson: false })).toBe("You can approve this run.");
  });
  it("after approval, says who posts", () => {
    expect(line({ status: "APPROVED", approvedById: "checker" })).toBe("You approved this run, so another payroll officer posts it.");
    expect(line({ status: "APPROVED", approvedById: "other" })).toBe("It has been approved, so you can post it.");
    expect(line({ status: "POSTED" })).toBeNull();
  });
});

describe("payRunMoves", () => {
  it("lets someone who did not prepare a draft approve it", () => {
    expect(payRunMoves(input()).approve).toEqual({ allowed: true, reason: null });
  });

  it("tells the preparer someone else approves, instead of a failing button", () => {
    expect(payRunMoves(input({}, { userId: "maker" })).approve).toEqual({ allowed: false, reason: PREPARED_IT_REASON });
  });

  it("lets the preparer approve when the policy's two-person rule is off", () => {
    expect(payRunMoves(input({ twoPerson: false }, { userId: "maker" })).approve.allowed).toBe(true);
  });

  it("hides Approve from people off the approval route and on non-draft runs", () => {
    expect(payRunMoves(input({}, { onApproverRoute: false })).approve).toEqual({ allowed: false, reason: null });
    expect(payRunMoves(input({ status: "APPROVED" })).approve).toEqual({ allowed: false, reason: null });
  });

  it("only posts approved runs, and never by their approver under the two-person rule", () => {
    expect(payRunMoves(input()).post.allowed).toBe(false);
    expect(payRunMoves(input({ status: "APPROVED", approvedById: "checker" })).post).toEqual({ allowed: false, reason: APPROVED_IT_REASON });
    expect(payRunMoves(input({ status: "APPROVED", approvedById: "other" })).post.allowed).toBe(true);
    expect(payRunMoves(input({ status: "APPROVED", approvedById: "checker", twoPerson: false })).post.allowed).toBe(true);
  });

  it("needs payroll.manage for every move except approve", () => {
    const moves = payRunMoves(input({ status: "APPROVED", approvedById: "other" }, { canManage: false }));
    expect(moves.post.allowed).toBe(false);
    expect(moves.recalculate.allowed).toBe(false);
    expect(moves.delete.allowed).toBe(false);
  });

  it("follows the lifecycle for reconcile, close and delete", () => {
    const posted = payRunMoves(input({ status: "POSTED" }));
    expect(posted.reconcile.allowed).toBe(true);
    expect(posted.close.allowed).toBe(true);
    expect(posted.recalculate.allowed).toBe(false);
    expect(payRunMoves(input({ status: "POSTED", recordDeletionAllowed: false })).delete.allowed).toBe(false);
    expect(payRunMoves(input({ status: "CLOSED" })).close.allowed).toBe(false);
  });
});

describe("payRunMoves while background work runs", () => {
  it("holds recalculate, approve, post and delete with the busy reason", () => {
    const moves = payRunMoves({
      status: "DRAFT",
      approvedById: null,
      preparerUserIds: ["maker"],
      twoPerson: true,
      recordDeletionAllowed: true,
      busy: "Recalculating",
      viewer: { userId: "checker", canManage: true, onApproverRoute: true },
    });
    expect(moves.recalculate).toEqual({ allowed: false, reason: "Recalculating" });
    expect(moves.approve).toEqual({ allowed: false, reason: "Recalculating" });
    expect(moves.delete).toEqual({ allowed: false, reason: "Recalculating" });
    expect(moves.post).toEqual({ allowed: false, reason: null });
  });
});

describe("payRunMoves when pay data changed after approval", () => {
  it("holds posting until the run is recalculated", () => {
    const moves = payRunMoves({
      status: "APPROVED",
      approvedById: "checker",
      preparerUserIds: ["maker"],
      twoPerson: true,
      recordDeletionAllowed: true,
      outOfDate: true,
      viewer: { userId: "maker", canManage: true, onApproverRoute: false },
    });
    expect(moves.post.allowed).toBe(false);
    expect(moves.post.reason).toMatch(/Pay data changed since this run was approved/);
    expect(moves.recalculate.allowed).toBe(true);
  });
});

