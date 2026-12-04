import { describe, expect, it } from "vitest";

import { hideDeletedEmployees, INCLUDE_DELETED_EMPLOYEES } from "@/src/lib/prisma-soft-delete";

describe("hideDeletedEmployees", () => {
  it("adds deletedAt: null to every Employee read", () => {
    for (const op of ["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "count", "aggregate", "groupBy"]) {
      expect(hideDeletedEmployees(op, { where: { id: "e1" } })).toEqual({ where: { id: "e1", deletedAt: null } });
    }
  });

  it("adds a where clause when there is none", () => {
    expect(hideDeletedEmployees("count", undefined)).toEqual({ where: { deletedAt: null } });
    expect(hideDeletedEmployees("findMany", { select: { id: true } })).toEqual({
      select: { id: true },
      where: { deletedAt: null },
    });
  });

  it("leaves writes alone", () => {
    for (const op of ["create", "update", "updateMany", "upsert", "delete", "deleteMany", "createMany"]) {
      const args = { where: { id: "e1" }, data: {} };
      expect(hideDeletedEmployees(op, args)).toBe(args);
    }
  });

  it("respects an explicit deletedAt, including the opt-out for audit labels", () => {
    const args = { where: { id: { in: ["e1"] }, ...INCLUDE_DELETED_EMPLOYEES } };
    expect(hideDeletedEmployees("findMany", args)).toBe(args);
    const onlyDeleted = { where: { deletedAt: { not: null } } };
    expect(hideDeletedEmployees("findMany", onlyDeleted)).toBe(onlyDeleted);
  });

  it("does not change the caller's object", () => {
    const args = { where: { id: "e1" } };
    hideDeletedEmployees("findFirst", args);
    expect(args).toEqual({ where: { id: "e1" } });
  });
});
