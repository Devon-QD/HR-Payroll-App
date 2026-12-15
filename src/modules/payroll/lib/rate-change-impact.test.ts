import { describe, expect, it } from "vitest";

import {
  OPEN_PAY_RUN_STATUSES,
  payRunsAffectedByRateChange,
  rateChangeReachesPayRun,
  rateChangeConfirmCopy,
  rateChangeResultMessage,
  rateChangeResultQuery,
  type OpenPayRunForRateChange,
} from "./rate-change-impact";

const run = (over: Partial<OpenPayRunForRateChange>): OpenPayRunForRateChange => ({
  id: "r1",
  runNumber: "PR-0001",
  periodName: "December 2026",
  periodYear: 2026,
  periodEndKey: "2026-12-31",
  approved: false,
  ...over,
});

describe("payRunsAffectedByRateChange", () => {
  const runs = [
    run({ id: "nov", periodName: "November 2026", periodEndKey: "2026-11-30" }),
    run({ id: "dec", periodEndKey: "2026-12-31", approved: true }),
    run({ id: "jan", periodName: "January 2027", periodYear: 2027, periodEndKey: "2027-01-31" }),
  ];

  it("keeps runs in the same tax year ending on or after the date", () => {
    expect(payRunsAffectedByRateChange(runs, "2026-12-01").map((r) => r.id)).toEqual(["dec"]);
    expect(payRunsAffectedByRateChange(runs, "2026-11-30").map((r) => r.id)).toEqual(["nov", "dec"]);
  });

  it("does not reach into another tax year", () => {
    expect(payRunsAffectedByRateChange(runs, "2027-01-01").map((r) => r.id)).toEqual(["jan"]);
  });

  it("uses the tax year the form names, as the save does", () => {
    expect(payRunsAffectedByRateChange(runs, "2026-12-01", 2027).map((r) => r.id)).toEqual(["jan"]);
    expect(payRunsAffectedByRateChange(runs, "2026-12-01", Number.NaN).map((r) => r.id)).toEqual(["dec"]);
  });

  it("ignores an empty or invalid date", () => {
    expect(payRunsAffectedByRateChange(runs, "")).toEqual([]);
    expect(payRunsAffectedByRateChange(runs, "2026-13")).toEqual([]);
  });
});

describe("rateChangeConfirmCopy", () => {
  it("is null when no run is affected", () => {
    expect(rateChangeConfirmCopy([])).toBeNull();
  });

  it("names each run and says when an approval will be cleared", () => {
    const copy = rateChangeConfirmCopy([run({}), run({ id: "b", runNumber: "PR-0002", approved: true })]);
    expect(copy?.title).toBe("Recalculate 2 open pay runs?");
    expect(copy?.approvedCount).toBe(1);
    expect(copy?.lines[0]).toBe("PR-0001 · December 2026: draft.");
    expect(copy?.lines[1]).toContain("approval will be cleared");
  });
});

describe("rateChangeResultMessage", () => {
  it("round-trips the counts the save action puts in the address", () => {
    const query = rateChangeResultQuery({ draftRunsRecalculated: 2, draftRunsFailed: 0, approvalsCleared: 1 });
    const message = rateChangeResultMessage(new URLSearchParams(query));
    expect(message?.tone).toBe("warning");
    expect(message?.text).toBe(
      "Saved. 2 open pay runs recalculated. 1 approval was cleared and needs approving again.",
    );
  });

  it("is a plain success when nothing open was touched", () => {
    const query = rateChangeResultQuery({ draftRunsRecalculated: 0, draftRunsFailed: 0, approvalsCleared: 0 });
    expect(rateChangeResultMessage(new URLSearchParams(query))).toEqual({ tone: "success", text: "Saved." });
  });

  it("asks for a manual recalculation when a run failed", () => {
    const query = rateChangeResultQuery({ draftRunsRecalculated: 0, draftRunsFailed: 1, approvalsCleared: 0 });
    expect(rateChangeResultMessage(new URLSearchParams(query))?.text).toContain("press Calculate all");
  });

  it("is null without the saved marker", () => {
    expect(rateChangeResultMessage(new URLSearchParams("recalculated=3"))).toBeNull();
  });
});

describe("rateChangeReachesPayRun", () => {
  it("is the one rule: same tax year, period ending on or after the date", () => {
    const scope = { taxYear: 2026, effectiveFromKey: "2026-12-01" };
    expect(rateChangeReachesPayRun({ periodYear: 2026, periodEndKey: "2026-12-31" }, scope)).toBe(true);
    expect(rateChangeReachesPayRun({ periodYear: 2026, periodEndKey: "2026-11-30" }, scope)).toBe(false);
    expect(rateChangeReachesPayRun({ periodYear: 2027, periodEndKey: "2027-01-31" }, scope)).toBe(false);
  });

  it("only reaches runs that are not posted", () => {
    expect([...OPEN_PAY_RUN_STATUSES]).toEqual(["DRAFT", "APPROVED"]);
  });
});

describe("rate change handed to the background", () => {
  it("says how many open pay runs are being recalculated", () => {
    const query = rateChangeResultQuery({ draftRunsRecalculated: 0, draftRunsFailed: 0, approvalsCleared: 0, queuedPayRuns: 2 });
    const message = rateChangeResultMessage(new URLSearchParams(query));
    expect(message?.text).toContain("2 open pay runs are being recalculated in the background");
    expect(message?.tone).toBe("success");
  });
});

