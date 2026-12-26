import { describe, expect, it } from "vitest";

import {
  batchStatusCountsAsDisburseSent,
  decidePayRunClose,
  evaluatePayRunCloseGates,
  payslipsReleasedForClose,
} from "./pay-run-close-policy";

const ready = {
  status: "POSTED",
  paymentPrepared: true,
  disburseSentOrReconciled: true,
  postedPayslipCount: 3,
  unreleasedCount: 0,
  releasePendingCount: 0,
};

describe("evaluatePayRunCloseGates", () => {
  it("blocks when payments are not prepared", () => {
    const result = evaluatePayRunCloseGates({
      ...ready,
      paymentPrepared: false,
    });
    expect(result.allSatisfied).toBe(false);
    expect(result.blocking.map((g) => g.id)).toContain("payments_prepared");
  });

  it("blocks when bank is neither sent nor reconciled", () => {
    const result = evaluatePayRunCloseGates({
      ...ready,
      disburseSentOrReconciled: false,
    });
    expect(result.blocking.map((g) => g.id)).toEqual([
      "disburse_sent_or_reconciled",
    ]);
  });

  it("treats RECONCILED status as satisfying the disburse gate", () => {
    const result = evaluatePayRunCloseGates({
      ...ready,
      status: "RECONCILED",
      disburseSentOrReconciled: false,
    });
    expect(result.allSatisfied).toBe(true);
  });

  it("blocks on unreleased or pending payslips", () => {
    expect(
      evaluatePayRunCloseGates({
        ...ready,
        unreleasedCount: 2,
      }).blocking.map((g) => g.id),
    ).toEqual(["payslips_released"]);

    expect(
      evaluatePayRunCloseGates({
        ...ready,
        releasePendingCount: 1,
      }).blocking.map((g) => g.id),
    ).toEqual(["payslips_released"]);
  });

  it("passes when all gates are satisfied", () => {
    const result = evaluatePayRunCloseGates(ready);
    expect(result.allSatisfied).toBe(true);
    expect(result.blocking).toEqual([]);
  });
});

describe("decidePayRunClose", () => {
  it("allows close without waive when gates pass", () => {
    const decision = decidePayRunClose(ready);
    expect(decision).toMatchObject({ ok: true, waived: false });
  });

  it("requires a waive reason when gates fail", () => {
    const decision = decidePayRunClose({
      ...ready,
      paymentPrepared: false,
    });
    expect(decision.ok).toBe(false);
    if (!decision.ok) {
      expect(decision.fieldErrors?.closeWaiveReason).toBeTruthy();
      expect(decision.message).toMatch(/give a reason/i);
    }
  });

  it("rejects a too-short waive reason", () => {
    const decision = decidePayRunClose(
      { ...ready, paymentPrepared: false },
      "short",
    );
    expect(decision.ok).toBe(false);
  });

  it("allows waived close with an audit reason", () => {
    const decision = decidePayRunClose(
      { ...ready, paymentPrepared: false, disburseSentOrReconciled: false },
      "Bank portal delayed; closing for month-end books.",
    );
    expect(decision).toMatchObject({ ok: true, waived: true });
  });
});

describe("helpers", () => {
  it("recognizes RELEASED/RECONCILED batches as sent", () => {
    expect(batchStatusCountsAsDisburseSent("RELEASED")).toBe(true);
    expect(batchStatusCountsAsDisburseSent("RECONCILED")).toBe(true);
    expect(batchStatusCountsAsDisburseSent("EXPORTED")).toBe(false);
    expect(batchStatusCountsAsDisburseSent("GENERATED")).toBe(false);
  });

  it("treats zero posted slips as released", () => {
    expect(
      payslipsReleasedForClose({
        postedPayslipCount: 0,
        unreleasedCount: 0,
        releasePendingCount: 0,
      }),
    ).toBe(true);
  });
});
