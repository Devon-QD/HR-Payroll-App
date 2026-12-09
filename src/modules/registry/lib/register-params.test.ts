import { describe, expect, it } from "vitest";

import { parseRegisterParams } from "./register-params";

describe("register URL params", () => {
  it("defaults to everyone's current references", () => {
    const filters = parseRegisterParams({});
    expect(filters.view).toBe("all");
    expect(filters.status).toBe("current");
    expect(filters.authorityIds).toEqual([]);
  });

  it("keeps scope and status apart", () => {
    const filters = parseRegisterParams({ view: "mine", status: "archived" });
    expect(filters.view).toBe("mine");
    expect(filters.status).toBe("archived");
  });

  it("reads old status tabs (view=bin, …) as a status", () => {
    for (const old of ["reserved", "cancelled", "archived", "bin"] as const) {
      const filters = parseRegisterParams({ view: old });
      expect(filters.view).toBe("all");
      expect(filters.status).toBe(old);
    }
  });

  it("ignores unknown views and statuses", () => {
    const filters = parseRegisterParams({ view: "everything", status: "deleted" });
    expect(filters.view).toBe("all");
    expect(filters.status).toBe("current");
  });

  it("joins old 'Sent to' into the authority filter without duplicates", () => {
    expect(parseRegisterParams({ authority: "a,b", destination: "b,c" }).authorityIds).toEqual(["a", "b", "c"]);
  });

  it("turns an old Year filter into its date range, unless dates are given", () => {
    const filters = parseRegisterParams({ year: "2025" });
    expect([filters.from, filters.to, filters.year]).toEqual(["2025-01-01", "2025-12-31", null]);
    const explicit = parseRegisterParams({ year: "2025", from: "2025-03-01" });
    expect([explicit.from, explicit.to]).toEqual(["2025-03-01", "2025-12-31"]);
    expect(parseRegisterParams({ year: "nonsense" }).from).toBeNull();
  });
});
