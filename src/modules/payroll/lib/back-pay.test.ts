import { describe, expect, it } from "vitest";

import { judgeMonth, type BackPayInput, type BackPayRun, type BackPaySlip } from "./back-pay";

const run = (id: string, kind: BackPayRun["kind"], postedAt: string | null): BackPayRun => ({ id, number: id, kind, status: postedAt ? "POSTED" : "DRAFT", postedAt: postedAt ? new Date(postedAt) : null });
const october = run("OCT", "REGULAR", "2026-10-28");
const slip = (r: BackPayRun, over: Partial<BackPaySlip> = {}): BackPaySlip => ({ run: r, status: r.postedAt ? "POSTED" : "DRAFT", baseSalary: 6000, exclusionReason: null, contractEnded: false, ...over });
const judge = (over: Partial<BackPayInput>) => judgeMonth({ regularRun: october, slips: [], stepsEnteredAt: [], coverage: null, suspended: null, decided: false, ...over });
const LATE = new Date("2026-12-01");

describe("months somebody is owed for", () => {
  it("owes a month they were never on, as an off-cycle run", () => {
    expect(judge({})).toMatchObject({ state: "OWED", kind: "MISSED", runKind: "OFF_CYCLE", source: { id: "OCT" } });
  });
  it("owes nothing when paid and the salary was known", () => {
    expect(judge({ slips: [slip(october)] }).state).toBe("NOTHING");
    expect(judge({ slips: [slip(october)], stepsEnteredAt: [new Date("2026-10-01")] }).state).toBe("NOTHING");
  });
  it("owes the difference when the salary changed afterwards", () => {
    expect(judge({ slips: [slip(october)], stepsEnteredAt: [LATE] })).toMatchObject({ state: "OWED", kind: "SHORT", runKind: "CORRECTION", source: { id: "OCT" } });
  });
  it("follows a draft run, then counts the posted one as settled", () => {
    expect(judge({ slips: [slip(run("X", "OFF_CYCLE", null))] }).state).toBe("IN_RUN");
    expect(judge({ slips: [slip(run("X", "OFF_CYCLE", "2026-12-05"))], stepsEnteredAt: [LATE] }).state).toBe("NOTHING");
    const correction = (at: string | null) => slip(run("C", "CORRECTION", at), { baseSalary: 0 });
    expect(judge({ slips: [slip(october), correction(null)], stepsEnteredAt: [LATE] }).state).toBe("IN_RUN");
    expect(judge({ slips: [slip(october), correction("2026-12-05")], stepsEnteredAt: [LATE] }).state).toBe("PAID");
  });
  it("never proposes a second correction, which would pay the first one again", () => {
    expect(judge({ slips: [slip(october), slip(run("C", "CORRECTION", "2026-12-05"), { baseSalary: 0 })], stepsEnteredAt: [LATE, new Date("2026-12-10")] }).state).toBe("BY_HAND");
  });
  it("does not propose what was left out on purpose or can't be known", () => {
    expect(judge({ suspended: "Unpaid leave" }).state).toBe("HELD");
    expect(judge({ slips: [slip(october, { status: "EXCLUDED", exclusionReason: "On strike" })] })).toMatchObject({ state: "HELD", reason: "Left out of OCT: On strike" });
    expect(judge({ coverage: "Salary not known yet." }).state).toBe("HELD");
    expect(judge({ coverage: "No contract covers this period." }).state).toBe("NOTHING");
    expect(judge({ slips: [slip(october, { status: "EXCLUDED", contractEnded: true })] }).state).toBe("OWED");
  });
  it("ignores a slip for gratuity alone, and respects a decision", () => {
    expect(judge({ slips: [slip(run("G", "OFF_CYCLE", "2026-11-01"), { baseSalary: 0 })] }).state).toBe("OWED");
    expect(judge({ decided: true }).state).toBe("DECIDED");
  });
});
