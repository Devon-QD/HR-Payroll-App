import { describe, expect, it } from "vitest";

import { directoryTextSearchWhere } from "@/src/modules/hr/lib/employee-directory-search";

describe("directoryTextSearchWhere", () => {
  it("matches a single token across name, number, position, and department", () => {
    const where = directoryTextSearchWhere("man");
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { employeeNumber: { contains: "man", mode: "insensitive" } },
        { firstName: { contains: "man", mode: "insensitive" } },
        { lastName: { contains: "man", mode: "insensitive" } },
        { position: { title: { contains: "man", mode: "insensitive" } } },
        { department: { name: { contains: "man", mode: "insensitive" } } },
      ]),
    );
  });

  it("requires each word to match when the query has multiple tokens", () => {
    const where = directoryTextSearchWhere("jane sales");
    expect(where.AND).toHaveLength(2);
    expect(where.AND).toEqual(
      expect.arrayContaining([
        {
          OR: expect.arrayContaining([
            { firstName: { contains: "jane", mode: "insensitive" } },
            { department: { name: { contains: "jane", mode: "insensitive" } } },
          ]),
        },
        {
          OR: expect.arrayContaining([
            { lastName: { contains: "sales", mode: "insensitive" } },
            { department: { name: { contains: "sales", mode: "insensitive" } } },
            { position: { title: { contains: "sales", mode: "insensitive" } } },
          ]),
        },
      ]),
    );
  });

  it("searches personal email only for HR (personal tier)", () => {
    const personal = { personalEmail: { contains: "ana@", mode: "insensitive" } };
    expect(directoryTextSearchWhere("ana@").OR).not.toContainEqual(personal);
    expect(directoryTextSearchWhere("ana@", { includePersonalEmail: true }).OR).toContainEqual(personal);
    expect(directoryTextSearchWhere("ana@").OR).toContainEqual({ workEmail: { contains: "ana@", mode: "insensitive" } });
  });
});
