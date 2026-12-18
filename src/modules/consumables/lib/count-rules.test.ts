import { describe, expect, it } from "vitest";

import { countDifference, countProgress } from "./count-rules";

describe("stock count rules", () => {
  it("differs by counted less expected, and not at all until counted", () => {
    expect(countDifference(10, 8)).toBe(-2);
    expect(countDifference(3, 5)).toBe(2);
    expect(countDifference(4, 4)).toBe(0);
    expect(countDifference(4, null)).toBe(0);
  });

  it("counts lines done", () => {
    expect(countProgress([{ counted: 1 }, { counted: null }, { counted: 0 }])).toEqual({ done: 2, total: 3 });
  });
});
