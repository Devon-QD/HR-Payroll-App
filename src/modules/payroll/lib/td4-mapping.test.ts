import { describe, expect, it } from "vitest";

import {
  defaultTd4Field,
  parseTd4Mapping,
  td4FieldResolver,
  td4ItemName,
  td4MappingFromForm,
  unconfirmedTd4Items,
} from "@/src/modules/payroll/lib/td4-mapping";

describe("TD4 pay item mapping", () => {
  it("groups every base salary line and every expense claim into one item", () => {
    expect(td4ItemName("Base salary — Senior ICT Officer")).toBe("Base salary");
    expect(td4ItemName("Expense reimbursement EXP-00012")).toBe("Expense reimbursement");
    expect(td4ItemName("  Phone   Allowance ")).toBe("Phone Allowance");
  });

  it("defaults match the TD4 before pay item settings", () => {
    const categories = new Set(["phone allowance", "travelling"]);
    expect(defaultTd4Field("Base salary", categories)).toBe("remuneration");
    expect(defaultTd4Field("Expense reimbursement", categories)).toBe("notReported");
    expect(defaultTd4Field("Travelling", categories)).toBe("travelAllowance");
    expect(defaultTd4Field("Phone Allowance", categories)).toBe("otherAllowance");
    expect(defaultTd4Field("Overtime", categories)).toBe("remuneration");
  });

  it("ignores locked items and unknown fields when parsing and reading the form", () => {
    expect(parseTd4Mapping({ items: { "Base salary": "commission", Bonus: "previousIncome", Phone: "nonsense" } })).toEqual({ items: { Bonus: "previousIncome" } });
    expect(td4MappingFromForm({ "item:Bonus": "commission", "item:Expense reimbursement": "remuneration", other: "x" })).toEqual({ items: { Bonus: "commission" } });
  });

  it("saved choices win over defaults; unconfirmed lists what's left", () => {
    const mapping = parseTd4Mapping({ items: { "Phone Allowance": "notReported" } });
    const fieldFor = td4FieldResolver(mapping, ["Phone Allowance"]);
    expect(fieldFor("Phone Allowance")).toBe("notReported");
    expect(fieldFor("Base salary — Manager")).toBe("remuneration");
    expect(unconfirmedTd4Items(["Base salary — Manager", "Phone Allowance", "Travelling", "Expense reimbursement EXP-1"], mapping)).toEqual(["Travelling"]);
  });
});
