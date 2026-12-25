import { describe, expect, it } from "vitest";

import { advanceRun, runItem, runSummary, startRun } from "@/src/core/dashboard/decision-run";

const items = ["a", "b", "c", "d"].map((id) => ({ id }));
const all = items.map((item) => item.id);
const note = { name: "Someone", word: "confirmed" };

describe("a run of decisions", () => {
  it("starts on the chosen item and keeps the others in order", () => {
    expect(startRun(items, "c")!.items.map((item) => item.id)).toEqual(["c", "a", "b", "d"]);
    expect(startRun(items, "gone")).toBeNull();
  });

  it("moves on after each decision and ends after the last", () => {
    let run = startRun(items, "a")!;
    run = advanceRun(run, "made", note, all);
    expect(runItem(run)?.id).toBe("b");
    expect(run.note).toEqual(note);
    run = advanceRun(run, "later", note, all);
    run = advanceRun(run, "made", note, all);
    run = advanceRun(run, "made", note, all);
    expect(runItem(run)).toBeNull();
    expect(run).toMatchObject({ made: ["a", "c", "d"], later: ["b"] });
    expect(runSummary(run)).toBe("3 decisions made, 1 put off until tomorrow");
    expect(advanceRun(run, "made", note, all)).toBe(run);
  });

  it("passes over an item someone else dealt with", () => {
    const run = advanceRun(startRun(items, "a")!, "made", note, ["a", "d"]);
    expect(runItem(run)?.id).toBe("d");
    expect(runItem(advanceRun(startRun(items, "a")!, "made", note, []))).toBeNull();
  });
});
