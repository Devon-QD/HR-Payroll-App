import { describe, expect, it } from "vitest";

import { payRunJobNotice, retryDelayMs } from "@/src/modules/payroll/lib/pay-engine-job-status";

const base = { progressDone: 0, progressTotal: 0, progressLabel: null, lastError: null, failedThisRun: false };

describe("pay engine jobs", () => {
  it("waits longer after each failed try", () => {
    expect(retryDelayMs(1)).toBe(30_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(9)).toBe(300_000);
  });

  it("tells the pay run page what is happening", () => {
    expect(payRunJobNotice(null)).toBeNull();
    expect(payRunJobNotice({ ...base, status: "QUEUED" })?.active).toBe(true);
    expect(payRunJobNotice({ ...base, status: "RUNNING", progressDone: 2, progressTotal: 5, progressLabel: "Pay run 3" })?.text).toBe(
      "Recalculating after a rate change (3 of 5): Pay run 3.",
    );
    expect(payRunJobNotice({ ...base, status: "DONE" })).toBeNull();
    expect(payRunJobNotice({ ...base, status: "DONE", failedThisRun: true })?.tone).toBe("warning");
    expect(payRunJobNotice({ ...base, status: "FAILED", lastError: "timeout" })?.text).toContain("(timeout)");
  });
});
