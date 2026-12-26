import { describe, expect, it } from "vitest";

import { gratuitiesPaidByLines, gratuityTaxHeld } from "./gratuity-on-run";

const gratuity = (id: string, employeeId: string, grossAmount: string) => ({ id, employeeId, grossAmount });
const line = (employeeId: string, amount: string) => ({ employeeId, amount });

describe("gratuitiesPaidByLines", () => {
  it("counts a gratuity as paid only when that person's payslip has its line", () => {
    const paid = gratuitiesPaidByLines([gratuity("a", "ana", "1000.00"), gratuity("b", "ben", "1000.00")], [line("ana", "1000")]);
    expect([...paid]).toEqual(["a"]);
  });

  it("pays nothing without lines", () => {
    expect(gratuitiesPaidByLines([gratuity("a", "ana", "1000")], []).size).toBe(0);
  });

  it("lets one line pay one gratuity, the one of the same amount", () => {
    const paid = gratuitiesPaidByLines([gratuity("old", "ana", "1000"), gratuity("new", "ana", "2000")], [line("ana", "2000.00")]);
    expect([...paid]).toEqual(["new"]);
  });

  it("still counts a line typed again at another amount, so it is never paid twice", () => {
    expect([...gratuitiesPaidByLines([gratuity("a", "ana", "1000")], [line("ana", "999.99")])]).toEqual(["a"]);
  });
});

it("says how the tax line comes off", () => {
  expect(gratuityTaxHeld(true)).toContain("its tax comes off with it");
  expect(gratuityTaxHeld(false)).toContain("first");
});
