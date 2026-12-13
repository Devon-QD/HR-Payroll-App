import { describe, expect, it } from "vitest";

import { asLinear, validateGraph } from "./graph";
import { addBeside, arrange, connect, insertOn, moveStage, newStage, removeStage, STARTERS, updateLink } from "./graph-edit";
import { END, START } from "./model";

const two = () => STARTERS.find((s) => s.id === "two")!.graph();
const errors = (g: ReturnType<typeof two>) => validateGraph(g).filter((i) => i.level === "error");

describe("Studio edits", () => {
  it("every starting point is valid", () => {
    for (const s of STARTERS) expect(errors(s.graph()), s.id).toEqual([]);
  });
  it("inserts between two stages and keeps the order", () => {
    const g = two();
    const next = insertOn(g, { from: "stage1", to: "stage2" }, newStage(g));
    expect(asLinear(next)!.map((s) => s.key)).toEqual(["stage1", "stage3", "stage2"]);
    expect(errors(next)).toEqual([]);
  });
  it("adds a stage beside another, and removing either leaves a straight line", () => {
    const g = two();
    const beside = addBeside(g, "stage1", newStage(g));
    expect(errors(beside)).toEqual([]);
    expect(arrange(beside).spots.get("stage3")).toMatchObject({ row: 1, columns: 2 });
    expect(arrange(beside).spots.get("stage2")!.row).toBe(2);
    for (const key of ["stage1", "stage3"]) expect(asLinear(removeStage(beside, key))!.map((s) => s.key)).toHaveLength(2);
  });
  it("removes the only stage without breaking start and end", () => {
    const g = STARTERS[0]!.graph();
    expect(removeStage(g, "stage1").transitions).toEqual([{ from: START, to: END, condition: null, otherwise: false }]);
  });
  it("swaps neighbours in a straight line only", () => {
    expect(asLinear(moveStage(two(), "stage2", -1))!.map((s) => s.key)).toEqual(["stage2", "stage1"]);
    const beside = addBeside(two(), "stage1", newStage(two()));
    expect(moveStage(beside, "stage2", -1)).toBe(beside);
  });
  it("asks for an otherwise path when every way on has a condition", () => {
    let g = connect(two(), "stage1", END);
    g = updateLink(g, { from: "stage1", to: "stage2" }, { condition: { match: "ALL", tests: [{ field: "days", op: "gt", value: 10 }] } });
    g = updateLink(g, { from: "stage1", to: END }, { otherwise: true });
    expect(errors(g)).toEqual([]);
    expect(errors(updateLink(g, { from: "stage1", to: END }, { otherwise: false, condition: { match: "ALL", tests: [{ field: "days", op: "lte", value: 5 }] } }))[0]!.message).toContain("otherwise");
  });
  it("still lays out a circle", () => {
    const g = connect(two(), "stage2", "stage1");
    expect(arrange(g).spots.size).toBe(4);
  });
});
