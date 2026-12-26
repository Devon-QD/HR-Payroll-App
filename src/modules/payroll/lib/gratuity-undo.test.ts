import { describe, expect, it } from "vitest";

import {
  canUndoGratuityApproval,
  payRunHoldsGratuity,
  readUndoneApproval,
  recalculateBlocker,
  statusBeforeApproval,
  undoApprovalBlocker,
} from "@/src/modules/payroll/lib/gratuity-undo";

const run = (status: string) => ({ runNumber: "PR-7", status });
const blocker = (status: string, payRun: ReturnType<typeof run> | null = null, taxRemittanceStatus = "PENDING") =>
  undoApprovalBlocker({ status, payRun, taxRemittanceStatus });

describe("undoing a gratuity approval", () => {
  it("is allowed while approved, and on a draft pay run", () => {
    expect(blocker("APPROVED")).toBeNull();
    expect(blocker("SCHEDULED", run("DRAFT"))).toBeNull();
    // Its pay run was deleted.
    expect(blocker("SCHEDULED")).toBeNull();
  });

  it("is refused on an approved pay run, saying how to unlock it", () => {
    expect(blocker("SCHEDULED", run("APPROVED"))).toMatch(/PR-7, which is approved.*Calculate all employees/);
  });

  it.each(["POSTED", "RECONCILED", "CLOSED"])("is refused on a %s pay run even before it is marked paid", (status) => {
    expect(blocker("SCHEDULED", run(status))).toMatch(/already paid on pay run PR-7.*correction pay run/);
    expect(blocker("PAID", run(status))).toMatch(/already paid on pay run PR-7/);
  });

  it("is refused when paid with no pay run left", () => {
    expect(blocker("PAID")).toMatch(/already paid/);
  });

  it.each(["ESTIMATED", "CALCULATED", "VOID", "INELIGIBLE"])("has nothing to undo when %s", (status) => {
    expect(blocker(status)).toMatch(/isn't approved/);
    expect(canUndoGratuityApproval(status)).toBe(false);
  });

  it("asks for the tax to be put back first", () => {
    expect(blocker("APPROVED", null, "REMITTED")).toMatch(/Undo that first/);
  });

  it("holds an amount only on a run past draft", () => {
    expect(payRunHoldsGratuity(null)).toBeNull();
    expect(payRunHoldsGratuity(run("DRAFT"))).toBeNull();
    expect(payRunHoldsGratuity(run("APPROVED"))).not.toBeNull();
  });
});

describe("working it out again", () => {
  it("points to Undo approval only where it can be used", () => {
    expect(recalculateBlocker("APPROVED")).toBe(
      "This gratuity is already approved, so it can't be worked out again. If it was approved by mistake, choose Undo approval first.",
    );
    expect(recalculateBlocker("SCHEDULED")).toMatch(/Undo approval/);
    expect(recalculateBlocker("PAID")).not.toMatch(/Undo approval/);
    for (const status of ["", "ESTIMATED", "CALCULATED", "INELIGIBLE", "VOID"]) expect(recalculateBlocker(status)).toBeNull();
  });
});

describe("where it goes back to", () => {
  const snapshot = (endDate: string, calculatedAt: string) => ({ contract: { endDate }, calculatedAt });
  it("is an estimate when the contract was still running", () => {
    expect(statusBeforeApproval({ snapshot: snapshot("2026-12-31", "2026-12-26T10:00:00.000Z"), calculatedAt: new Date() })).toBe("ESTIMATED");
  });
  it("is worked out once the contract had ended", () => {
    expect(statusBeforeApproval({ snapshot: snapshot("2026-12-26", "2026-12-26T10:00:00.000Z"), calculatedAt: null })).toBe("CALCULATED");
  });
  it("uses the saved date when an old record has no details", () => {
    expect(statusBeforeApproval({ snapshot: null, calculatedAt: new Date() })).toBe("CALCULATED");
    expect(statusBeforeApproval({ snapshot: null, calculatedAt: null })).toBe("ESTIMATED");
  });
});

describe("reading an undo back from the audit log", () => {
  const createdAt = new Date("2026-12-26T12:00:00.000Z");
  it("gives both people, both times and the reason", () => {
    expect(
      readUndoneApproval({
        userId: "b",
        createdAt,
        oldValues: { approvedByUserId: "a", approvedAt: "2026-12-25T09:00:00.000Z" },
        newValues: { approvalUndone: true, reason: "Wrong salary" },
      }),
    ).toEqual({ approvedByUserId: "a", approvedAt: "2026-12-25T09:00:00.000Z", undoneByUserId: "b", undoneAt: createdAt.toISOString(), reason: "Wrong salary" });
  });
  it("ignores other entries", () => {
    expect(readUndoneApproval({ userId: "b", createdAt, oldValues: null, newValues: { status: "APPROVED" } })).toBeNull();
    expect(readUndoneApproval({ userId: "b", createdAt, oldValues: null, newValues: null })).toBeNull();
  });
});
