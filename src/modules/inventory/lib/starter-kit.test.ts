import { describe, expect, it } from "vitest";

import { parseKitLines, stillToChoose } from "@/src/modules/inventory/lib/starter-kit";

describe("starter kit lines", () => {
  it("adds up the same thing and keeps the rest", () => {
    expect(parseKitLines([{ kind: "item", id: "pen", quantity: 2 }, { kind: "asset", id: "laptop", quantity: 1 }, { kind: "item", id: "pen", quantity: "1" }])).toEqual([
      { kind: "item", id: "pen", quantity: 3 },
      { kind: "asset", id: "laptop", quantity: 1 },
    ]);
  });
  it("refuses what it cannot read", () => {
    expect(parseKitLines("pens")).toBeNull();
    expect(parseKitLines([{ kind: "item", id: "pen", quantity: 0 }])).toBeNull();
    expect(parseKitLines([{ kind: "asset", id: "laptop", quantity: 1.5 }])).toBeNull();
    expect(parseKitLines([{ kind: "other", id: "x", quantity: 1 }])).toBeNull();
  });
});

describe("equipment still to choose", () => {
  const laptop = { name: "Laptops", categoryIds: ["laptops", "small-laptops"], quantity: 1 };
  const screen = { name: "Monitors", categoryIds: ["monitors"], quantity: 2 };
  it("drops as pieces go on the ticket, counting each once", () => {
    expect(stillToChoose([laptop, screen], []).map((w) => w.left)).toEqual([1, 2]);
    expect(stillToChoose([laptop, screen], [{ categoryId: "small-laptops" }, { categoryId: "monitors" }]).map((w) => [w.name, w.left])).toEqual([["Monitors", 1]]);
    expect(stillToChoose([laptop, laptop], [{ categoryId: "laptops" }])).toHaveLength(1);
    expect(stillToChoose([laptop], [{ categoryId: null }])).toHaveLength(1);
  });
});
