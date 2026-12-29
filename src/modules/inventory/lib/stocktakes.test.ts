import { describe, expect, it } from "vitest";

import { postingLines, scopesOverlap, staleLines, submitProblems, summarize, variance, type CountLine } from "@/src/modules/inventory/lib/stocktakes";

const line = (over: Partial<CountLine>): CountLine => ({
  id: "l",
  itemId: "i",
  locationId: "loc",
  batchId: null,
  expected: 10000,
  counted: null,
  reason: null,
  ...over,
});

describe("variance and summary", () => {
  it("is null until counted", () => {
    expect(variance(line({}))).toBeNull();
    expect(variance(line({ counted: 8000 }))).toBe(-2000);
  });

  it("adds up matches, gains and losses", () => {
    expect(
      summarize([line({ counted: 10000 }), line({ counted: 12000 }), line({ counted: 7000 }), line({ counted: null })]),
    ).toEqual({ lines: 4, counted: 3, matching: 1, over: 1, short: 1, gained: 2000, lost: 3000 });
  });
});

describe("submitProblems", () => {
  it("wants every line counted and every difference explained", () => {
    expect(submitProblems([line({}), line({ counted: 9000 })])).toEqual(["1 line is not counted yet. Enter 0 for anything not there.", "1 difference needs a reason."]);
  });
  it("wants a note with Other", () => {
    expect(submitProblems([line({ counted: 9000, reason: "OTHER" })])).toEqual(['1 line with "Other" needs a note.']);
    expect(submitProblems([line({ counted: 9000, reason: "OTHER", note: "Found behind the cabinet" })])).toEqual([]);
  });
  it("is ready when everything matches", () => {
    expect(submitProblems([line({ counted: 10000 })])).toEqual([]);
  });
  it("refuses an empty count", () => {
    expect(submitProblems([])).toHaveLength(1);
  });
});

describe("used by staff", () => {
  it("is a reason only when there is less than expected", () => {
    expect(submitProblems([line({ counted: 7000, reason: "USED" })])).toEqual([]);
    expect(submitProblems([line({ counted: 12000, reason: "USED" })])).toHaveLength(1);
    expect(postingLines([line({ counted: 7000, reason: "USED" })])[0]).toMatchObject({ direction: "remove", quantity: 3000, used: true });
  });
});

describe("postingLines", () => {
  it("adds what was found and takes away what is missing, skipping matches", () => {
    expect(
      postingLines([
        line({ id: "a", counted: 12000, reason: "UNRECORDED_RECEIPT" }),
        line({ id: "b", counted: 10000 }),
        line({ id: "c", counted: 0, reason: "LOST" }),
      ]),
    ).toEqual([
      { lineId: "a", itemId: "i", locationId: "loc", batchId: null, quantity: 2000, direction: "add", reason: "Delivered without being recorded", used: false },
      { lineId: "c", itemId: "i", locationId: "loc", batchId: null, quantity: 10000, direction: "remove", reason: "Lost or missing", used: false },
    ]);
  });
});

describe("staleLines", () => {
  it("finds lines whose stock moved since the count started", () => {
    const lines = [line({ id: "a", itemId: "x" }), line({ id: "b", itemId: "y" })];
    const current = new Map([
      ["x", 10000],
      ["y", 9000],
    ]);
    expect(staleLines(lines, current, (l) => l.itemId).map((l) => l.id)).toEqual(["b"]);
  });
});

describe("scopesOverlap", () => {
  it("treats an empty list as every place", () => {
    expect(scopesOverlap([], ["a"])).toBe(true);
    expect(scopesOverlap(["a"], ["b"])).toBe(false);
    expect(scopesOverlap(["a", "b"], ["b"])).toBe(true);
  });
});
