import { describe, expect, it } from "vitest";

import { parsePeopleDirectorySearchParams } from "./people-directory-params";

describe("parsePeopleDirectorySearchParams", () => {
  it("reads the tab, filters and page", () => {
    const filters = parsePeopleDirectorySearchParams(
      { view: "former", status: "RETIRED", page: "2", query: " Lee" },
      { canIncludeBoard: false },
    );
    expect(filters).toMatchObject({ view: "former", status: "RETIRED", page: 2, query: " Lee", show: "all" });
  });

  it("lets only HR include Board members", () => {
    expect(parsePeopleDirectorySearchParams({ includeBoard: "1" }, { canIncludeBoard: false }).includeBoard).toBe(false);
    expect(parsePeopleDirectorySearchParams({ includeBoard: "1" }, { canIncludeBoard: true }).includeBoard).toBe(true);
  });

  it("falls back to page 1 and ignores blanks", () => {
    const filters = parsePeopleDirectorySearchParams({ page: "x", status: "" }, { canIncludeBoard: true });
    expect(filters.page).toBe(1);
    expect(filters.status).toBeUndefined();
  });
});
