import { describe, expect, it } from "vitest";

import {
  buildPayRunDisburseFlow,
  payRunDisburseAchBranchHint,
  payRunDisburseNextAction,
} from "./pay-run-disburse-flow";

const base = {
  payRunId: "run-1",
  paymentPrepared: false,
  hasBankWorksheet: false,
  hasMarkedSent: false,
  hasReconciled: false,
  achExportEnabled: false,
  activeBatchId: null as string | null,
};

describe("buildPayRunDisburseFlow", () => {
  it("starts at Prepare after post", () => {
    const steps = buildPayRunDisburseFlow({
      ...base,
      status: "POSTED",
    });
    expect(steps[0]).toMatchObject({ id: "prepare", state: "current" });
    expect(payRunDisburseNextAction(steps)?.stepId).toBe("prepare");
  });

  it("walks Prepare → worksheet → sent → reconcile", () => {
    const prepared = buildPayRunDisburseFlow({
      ...base,
      status: "POSTED",
      paymentPrepared: true,
    });
    expect(prepared.find((s) => s.id === "worksheet")?.state).toBe("current");
    expect(prepared.find((s) => s.id === "worksheet")?.href).toContain(
      "bank-export-xlsx",
    );

    const worksheet = buildPayRunDisburseFlow({
      ...base,
      status: "POSTED",
      paymentPrepared: true,
      hasBankWorksheet: true,
    });
    expect(worksheet.find((s) => s.id === "sent")?.state).toBe("current");

    const sent = buildPayRunDisburseFlow({
      ...base,
      status: "POSTED",
      paymentPrepared: true,
      hasBankWorksheet: true,
      hasMarkedSent: true,
      activeBatchId: "batch-1",
    });
    expect(sent.find((s) => s.id === "reconcile")?.state).toBe("current");
    expect(sent.find((s) => s.id === "reconcile")?.href).toContain(
      "/payments/batch-1",
    );

    const reconciled = buildPayRunDisburseFlow({
      ...base,
      status: "POSTED",
      paymentPrepared: true,
      hasBankWorksheet: true,
      hasMarkedSent: true,
      hasReconciled: true,
    });
    expect(reconciled.every((s) => s.state === "complete")).toBe(true);
    expect(payRunDisburseNextAction(reconciled)).toBeNull();
  });

  it("completes the path when the pay run is RECONCILED", () => {
    const steps = buildPayRunDisburseFlow({
      ...base,
      status: "RECONCILED",
      paymentPrepared: true,
      hasBankWorksheet: true,
    });
    expect(steps.every((s) => s.state === "complete")).toBe(true);
  });
});

describe("payRunDisburseAchBranchHint", () => {
  it("hides ACH when the flag is off", () => {
    expect(
      payRunDisburseAchBranchHint({
        achExportEnabled: false,
        paymentPrepared: true,
        payRunId: "run-1",
      }),
    ).toBeNull();
  });

  it("exposes ACH as an optional branch after prepare", () => {
    expect(
      payRunDisburseAchBranchHint({
        achExportEnabled: true,
        paymentPrepared: true,
        payRunId: "run-1",
      }),
    ).toMatchObject({
      label: "First Citizens file (optional)",
      href: "/payroll/runs/run-1/ach",
    });
  });
});
