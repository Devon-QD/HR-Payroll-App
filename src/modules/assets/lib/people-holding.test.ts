import { describe, expect, it } from "vitest";

import { findPeople, itemsLine, peopleHolding } from "./people-holding";

const ana = { id: "p1", name: "Ana Lee", department: "Finance", board: false };
const rows = peopleHolding([
  { id: "a2", name: "Phone", number: "AST-2", overdue: true, person: ana },
  { id: "a3", name: "Laptop", number: "AST-3", overdue: false, person: { id: "p2", name: "Abe Cole", department: null, board: true } },
  { id: "a1", name: "Laptop", number: "AST-1", overdue: false, person: ana },
]);

describe("who has what", () => {
  it("puts equipment under each person, by name", () => {
    expect(rows.map((row) => [row.name, row.items.map((item) => item.number), row.overdue])).toEqual([["Abe Cole", ["AST-3"], 0], ["Ana Lee", ["AST-1", "AST-2"], 1]]);
  });
  it("finds a person by name, department or what they have", () => {
    for (const query of ["ana", "finance lee", "ast-2", "  "]) expect(findPeople(rows, query).map((row) => row.name)).toContain("Ana Lee");
    expect(findPeople(rows, "ana ast-3")).toEqual([]);
  });
  it("names a few and counts the rest", () => {
    expect(itemsLine([{ name: "A" }, { name: "B" }])).toBe("A, B");
    expect(itemsLine([..."ABCDE"].map((name) => ({ name })))).toBe("A, B, C and 2 more");
  });
});
