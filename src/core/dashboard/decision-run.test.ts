import { describe, expect, it } from "vitest";

import { advanceRun, peopleAnswered, runItem, runSummary, startRun } from "@/src/core/dashboard/decision-run";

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

describe("peopleAnswered", () => {
  const item = (id: string, category: string, employeeId?: string) => ({ id, category, employeeId });
  it("counts each person once, only for answers they were waiting for", () => {
    let run = startRun([item("a", "leave", "p1"), item("b", "leave", "p1"), item("c", "changes", "p2"), item("d", "probation", "p3")], "a")!;
    for (let i = 0; i < 4; i += 1) run = advanceRun(run, "made", { name: "x", word: "approved" }, ["a", "b", "c", "d"]);
    expect(peopleAnswered(run)).toBe("2 people have their answer.");
  });
  it("says nothing when it was only put off", () => {
    const run = advanceRun(startRun([item("a", "leave", "p1")], "a")!, "later", { name: "x", word: "put off" }, []);
    expect(peopleAnswered(run)).toBeNull();
  });
});
