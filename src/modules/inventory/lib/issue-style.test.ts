import { describe, expect, it } from "vitest";

import { issueStyleOf, selfServeCategoryIds } from "./issue-style";

const nodes = [
  { id: "stationery", parentId: null, issueStyle: "SELF_SERVE" },
  { id: "pens", parentId: "stationery", issueStyle: null },
  { id: "toner", parentId: "stationery", issueStyle: "RECORDED" },
  { id: "other", parentId: null, issueStyle: null },
];

describe("how a kind of stock is given out", () => {
  it("follows the parent unless it has its own choice", () => {
    expect(selfServeCategoryIds(nodes)).toEqual(["stationery", "pens"]);
  });
  it("works as today when nothing is chosen, and survives a loop", () => {
    expect(issueStyleOf("other", nodes)).toBe("RECORDED");
    expect(issueStyleOf("a", [{ id: "a", parentId: "b", issueStyle: null }, { id: "b", parentId: "a", issueStyle: null }])).toBe("RECORDED");
  });
});
