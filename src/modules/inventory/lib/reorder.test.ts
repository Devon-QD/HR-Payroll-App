import { describe, expect, it } from "vitest";

import { reorderDetail, reorderHref, reorderIds, reorderText, type ReorderRow } from "./reorder";

const row = (over: Partial<ReorderRow> = {}): ReorderRow => ({
  id: "a",
  name: "Black toner",
  available: 0,
  stock: "out",
  suggested: 10,
  unit: { name: "box", plural: "boxes" },
  levels: { reorderAt: 5 },
  ...over,
});

describe("reordering stock", () => {
  it("says what is left and what to order", () => {
    expect(reorderDetail(row())).toBe("None left · reorder at 5 · suggest 10");
    expect(reorderDetail(row({ available: 2, suggested: null, levels: null }))).toMatch(/^2 \S+ left$/);
  });
  it("starts one requisition for the items chosen", () => {
    expect(reorderHref("rq", [{ id: "a" }, { id: "b" }])).toBe("/registry/new?type=rq&reorder=a%2Cb");
    expect(reorderIds("a, b,,a")).toEqual(["a", "b"]);
    expect(reorderIds(undefined)).toEqual([]);
  });
  it("fills in the subject and the amounts", () => {
    expect(reorderText([row()])?.subject).toBe("Reorder Black toner");
    const both = reorderText([row(), row({ id: "b", name: "Paper", suggested: null })]);
    expect(both?.subject).toBe("Reorder 2 stock items");
    expect(both?.description).toMatch(/^Black toner: 10 .+\nPaper: amount to be decided$/);
    expect(reorderText([])).toBeNull();
  });
});
