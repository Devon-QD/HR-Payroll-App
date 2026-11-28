import { describe, expect, it } from "vitest";

import {
  buildPayRunCloseChecklist,
  payRunCloseNextAction,
} from "./pay-run-close-checklist";

const base = {
  payRunId: "run-1",
  periodKey: "2026-07",
  hasRecalculated: false,
  exceptionCount: 0,
  paymentPrepared: false,
  hasBankFile: false,
  postedPayslipCount: 0,
  unreleasedCount: 0,
  releasePendingCount: 0,
  remittanceComplete: false,
};

describe("buildPayRunCloseChecklist", () => {
  it("starts at Calc for a fresh draft", () => {
    const steps = buildPayRunCloseChecklist({
      ...base,
      status: "DRAFT",
    });
    expect(steps[0]).toMatchObject({ id: "calc", state: "current" });
    expect(steps.every((s, i) => i === 0 || s.state === "upcoming")).toBe(true);
  });

  it("moves to Exceptions when calc done and variance remains", () => {
    const steps = buildPayRunCloseChecklist({
      ...base,
      status: "DRAFT",
      hasRecalculated: true,
      exceptionCount: 2,
    });
    expect(steps.find((s) => s.id === "calc")?.state).toBe("complete");
    expect(steps.find((s) => s.id === "exceptions")?.state).toBe("current");
  });

  it("skips Exceptions when no flags after calc", () => {
    const steps = buildPayRunCloseChecklist({
      ...base,
      status: "DRAFT",
      hasRecalculated: true,
      exceptionCount: 0,
    });
    expect(steps.find((s) => s.id === "exceptions")?.state).toBe("complete");
    expect(steps.find((s) => s.id === "approve")?.state).toBe("current");
  });

  it("completes Approve and advances to Post when approved", () => {
    const steps = buildPayRunCloseChecklist({
      ...base,
      status: "APPROVED",
      hasRecalculated: true,
    });
    expect(steps.find((s) => s.id === "approve")?.state).toBe("complete");
    expect(steps.find((s) => s.id === "post")?.state).toBe("current");
  });

  it("walks post-post ops: prepare → bank → release → remit", () => {
    const afterPost = buildPayRunCloseChecklist({
      ...base,
      status: "POSTED",
      hasRecalculated: true,
      postedPayslipCount: 3,
      unreleasedCount: 3,
    });
    expect(afterPost.find((s) => s.id === "post")?.state).toBe("complete");
    expect(afterPost.find((s) => s.id === "prepare")?.state).toBe("current");

    const prepared = buildPayRunCloseChecklist({
      ...base,
      status: "POSTED",
      hasRecalculated: true,
      paymentPrepared: true,
      postedPayslipCount: 3,
      unreleasedCount: 3,
    });
    const bankStep = prepared.find((s) => s.id === "bank_file");
    expect(bankStep?.state).toBe("current");
    expect(bankStep?.label).toBe("Bank worksheet");
    expect(bankStep?.href).toContain("/bank-export-xlsx");

    const banked = buildPayRunCloseChecklist({
      ...base,
      status: "POSTED",
      hasRecalculated: true,
      paymentPrepared: true,
      hasBankFile: true,
      postedPayslipCount: 3,
      unreleasedCount: 3,
    });
    expect(banked.find((s) => s.id === "release")?.state).toBe("current");

    const released = buildPayRunCloseChecklist({
      ...base,
      status: "POSTED",
      hasRecalculated: true,
      paymentPrepared: true,
      hasBankFile: true,
      postedPayslipCount: 3,
      unreleasedCount: 0,
      releasePendingCount: 0,
    });
    expect(released.find((s) => s.id === "remit")?.state).toBe("current");
    expect(released.find((s) => s.id === "remit")?.href).toContain(
      "remittance-kit?month=2026-07",
    );
    expect(released.find((s) => s.id === "remit")?.hint).toMatch(
      /remittance ledger/i,
    );
  });

  it("keeps Remit open when CLOSED but ledger incomplete", () => {
    const steps = buildPayRunCloseChecklist({
      ...base,
      status: "CLOSED",
      hasRecalculated: true,
      paymentPrepared: true,
      hasBankFile: true,
      postedPayslipCount: 2,
      unreleasedCount: 0,
      remittanceComplete: false,
    });
    expect(steps.find((s) => s.id === "remit")?.state).toBe("current");
    expect(payRunCloseNextAction(steps)?.label).toMatch(/remittance ledger/i);
  });

  it("marks everything complete when CLOSED and remittance ledger filed", () => {
    const steps = buildPayRunCloseChecklist({
      ...base,
      status: "CLOSED",
      hasRecalculated: true,
      paymentPrepared: true,
      hasBankFile: true,
      postedPayslipCount: 2,
      unreleasedCount: 0,
      remittanceComplete: true,
    });
    expect(steps.every((s) => s.state === "complete")).toBe(true);
    expect(payRunCloseNextAction(steps)).toBeNull();
  });
});
