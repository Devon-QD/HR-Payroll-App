import { describe, expect, it } from "vitest";

import { payRunJobNotice, retryDelayMs } from "@/src/modules/payroll/lib/pay-engine-job-status";

const base = { kind: "RATE_CHANGE_RECALC" as const, progressDone: 0, progressTotal: 0, progressLabel: null, lastError: null, failedThisRun: false, changes: [], finishedAt: null };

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
      "A rate change, so this pay run is being recalculated (3 of 5): Pay run 3.",
    );
    expect(payRunJobNotice({ ...base, status: "DONE" })).toBeNull();
    expect(payRunJobNotice({ ...base, status: "DONE", failedThisRun: true })?.tone).toBe("warning");
    expect(payRunJobNotice({ ...base, status: "FAILED", lastError: "timeout" })?.text).toContain("(timeout)");
  });
});

describe("pay data changes", () => {
  it("says a draft was updated, and lists what changed", () => {
    const notice = payRunJobNotice({ ...base, kind: "INPUTS_REFRESH", status: "DONE", changes: ["Jane Doe: gross 5,000.00 → 5,500.00"] });
    expect(notice?.title).toBe("Updated automatically");
    expect(notice?.changes).toEqual(["Jane Doe: gross 5,000.00 → 5,500.00"]);
  });

  it("warns on an approved run without changing it", () => {
    const notice = payRunJobNotice({ ...base, kind: "INPUTS_CHANGED", status: "DONE", changes: ["Jane Doe: net 1.00 → 2.00"] });
    expect(notice?.tone).toBe("warning");
    expect(notice?.text).toMatch(/Press Calculate all/);
  });
});

