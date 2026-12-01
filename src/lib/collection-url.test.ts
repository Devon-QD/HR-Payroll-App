import { describe, expect, it } from "vitest";

import {
  applyListReturnToCrumbs,
  ariaSortFor,
  clampPage,
  currentListHref,
  listHref,
  neighbourRecords,
  nextSortState,
  pageHref,
  pageRange,
  pageWindow,
  paginateRows,
  parsePageParam,
  parseSortOrder,
  readFromParam,
  sortHref,
  sortRows,
  totalPagesFor,
  withFromParam,
  type ListUrlState,
} from "./collection-url";
import {
  deriveFilterChips,
  removeFilterValue,
} from "./list-filter-url";

const people: ListUrlState = {
  basePath: "/people",
  params: {
    query: "smith",
    status: "ACTIVE",
    sort: "name",
    order: "asc",
    page: "3",
  },
};

describe("sorting", () => {
  it("flips the active column and starts others in their default order", () => {
    expect(nextSortState({ field: "name", order: "asc" }, "name")).toEqual({
      field: "name",
      order: "desc",
    });
    expect(nextSortState({ field: "name", order: "desc" }, "name")).toEqual({
      field: "name",
      order: "asc",
    });
    expect(nextSortState({ field: "name", order: "asc" }, "hireDate", "desc")).toEqual({
      field: "hireDate",
      order: "desc",
    });
  });

  it("builds a sort link that keeps filters and drops the page", () => {
    const href = sortHref(people, { field: "name", order: "asc" }, "name");
    expect(href).toBe("/people?query=smith&status=ACTIVE&sort=name&order=desc");
    expect(href).not.toContain("page=");
  });

  it("honours custom sort/order param names", () => {
    const state: ListUrlState = {
      basePath: "/payroll/runs",
      params: { year: "2026", by: "period", dir: "desc" },
      sortParam: "by",
      orderParam: "dir",
    };
    expect(sortHref(state, { field: "period", order: "desc" }, "status")).toBe(
      "/payroll/runs?year=2026&by=status&dir=asc",
    );
  });

  it("reports aria-sort for the active column only", () => {
    const sort = { field: "name", order: "desc" as const };
    expect(ariaSortFor(sort, "name")).toBe("descending");
    expect(ariaSortFor(sort, "status")).toBe("none");
  });

  it("parses order params defensively", () => {
    expect(parseSortOrder("desc")).toBe("desc");
    expect(parseSortOrder("DROP TABLE")).toBe("asc");
    expect(parseSortOrder(undefined, "desc")).toBe("desc");
    expect(parseSortOrder(["asc", "desc"])).toBe("asc");
  });

  it("sorts rows in memory with empties last and a stable order", () => {
    const rows = [
      { n: "b", d: new Date("2026-02-01") },
      { n: "", d: null },
      { n: "a10", d: new Date("2026-01-01") },
      { n: "a2", d: new Date("2026-03-01") },
    ];
    expect(sortRows(rows, (r) => r.n, "asc").map((r) => r.n)).toEqual([
      "a2",
      "a10",
      "b",
      "",
    ]);
    expect(sortRows(rows, (r) => r.n, "desc").map((r) => r.n)).toEqual([
      "b",
      "a10",
      "a2",
      "",
    ]);
    expect(sortRows(rows, (r) => r.d, "desc").map((r) => r.n)).toEqual([
      "a2",
      "b",
      "a10",
      "",
    ]);
    expect(sortRows(rows, undefined, "asc")).toEqual(rows);
  });
});

describe("pagination", () => {
  it("parses page params and rejects junk", () => {
    expect(parsePageParam("4")).toBe(4);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-2")).toBe(1);
    expect(parsePageParam("abc")).toBe(1);
    expect(parsePageParam(undefined)).toBe(1);
    expect(parsePageParam(["2", "5"])).toBe(2);
  });

  it("clamps pages into range", () => {
    expect(clampPage(9, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(2, 0)).toBe(1);
  });

  it("builds page links that keep filters and sort", () => {
    expect(pageHref(people, 4)).toBe(
      "/people?query=smith&status=ACTIVE&sort=name&order=asc&page=4",
    );
    // Page 1 is the bare list URL.
    expect(pageHref(people, 1)).toBe(
      "/people?query=smith&status=ACTIVE&sort=name&order=asc",
    );
  });

  it("supports a custom page param", () => {
    const state: ListUrlState = {
      basePath: "/administration/audit",
      params: { actor: "x", p: "2" },
      pageParam: "p",
    };
    expect(pageHref(state, 3)).toBe("/administration/audit?actor=x&p=3");
    expect(listHref(state, { actor: "y" })).toBe("/administration/audit?actor=y");
    expect(currentListHref(state)).toBe("/administration/audit?actor=x&p=2");
  });

  it("filter changes go back to page 1", () => {
    expect(listHref(people, { status: "ON_LEAVE" })).toBe(
      "/people?query=smith&status=ON_LEAVE&sort=name&order=asc",
    );
    expect(listHref(people, { status: undefined })).toBe(
      "/people?query=smith&sort=name&order=asc",
    );
  });

  it("current list URL keeps the page", () => {
    expect(currentListHref(people)).toBe(
      "/people?query=smith&status=ACTIVE&sort=name&order=asc&page=3",
    );
  });

  it("windows page numbers with gaps", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(2, 4)).toEqual([1, 2, 3, 4]);
    expect(pageWindow(6, 12)).toEqual([1, "gap", 5, 6, 7, "gap", 12]);
    // A single skipped page is shown rather than hidden behind a gap.
    expect(pageWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageWindow(1, 10)).toEqual([1, 2, "gap", 10]);
  });

  it("computes totals and ranges", () => {
    expect(totalPagesFor(0, 25)).toBe(1);
    expect(totalPagesFor(51, 25)).toBe(3);
    expect(pageRange(3, 25, 51)).toEqual({ from: 51, to: 51 });
    expect(pageRange(1, 25, 0)).toEqual({ from: 0, to: 0 });
  });

  it("paginates in-memory rows and clamps out-of-range pages", () => {
    const rows = Array.from({ length: 7 }, (_, i) => i + 1);
    expect(paginateRows(rows, 2, 3)).toEqual({
      rows: [4, 5, 6],
      page: 2,
      totalPages: 3,
      total: 7,
    });
    expect(paginateRows(rows, 99, 3).rows).toEqual([7]);
  });
});

describe("record context (?from=)", () => {
  it("adds the list URL to record links, keeping existing params and hash", () => {
    expect(withFromParam("/people/employees/1", "/people?status=ACTIVE&page=2")).toBe(
      "/people/employees/1?from=%2Fpeople%3Fstatus%3DACTIVE%26page%3D2",
    );
    expect(withFromParam("/assets/9?tab=history#log", "/assets")).toBe(
      "/assets/9?tab=history&from=%2Fassets#log",
    );
  });

  it("refuses unsafe list URLs", () => {
    expect(withFromParam("/x/1", "https://evil.example/")).toBe("/x/1");
    expect(withFromParam("/x/1", "//evil.example")).toBe("/x/1");
    expect(readFromParam("/\\evil.example")).toBeNull();
    expect(readFromParam("javascript:alert(1)")).toBeNull();
    expect(readFromParam("/people?status=ACTIVE")).toBe("/people?status=ACTIVE");
  });

  it("finds neighbours, treating record tabs as the record", () => {
    const paths = ["/people/employees/a", "/people/employees/b", "/people/employees/c"];
    expect(neighbourRecords(paths, "/people/employees/b")).toEqual({
      index: 1,
      previous: "/people/employees/a",
      next: "/people/employees/c",
    });
    expect(neighbourRecords(paths, "/people/employees/a/leave").next).toBe(
      "/people/employees/b",
    );
    // Prefix must end at a path segment.
    expect(neighbourRecords(paths, "/people/employees/ab").index).toBe(-1);
  });

  it("points the list breadcrumb at the exact list URL", () => {
    const crumbs = [
      { label: "People", href: "/people", current: false },
      { label: "Jane", href: "/people/employees/1", current: true },
    ];
    expect(applyListReturnToCrumbs(crumbs, "/people?status=ACTIVE")[0]!.href).toBe(
      "/people?status=ACTIVE",
    );
    expect(applyListReturnToCrumbs(crumbs, "https://evil.example/people")).toBe(crumbs);
    expect(applyListReturnToCrumbs(crumbs, null)).toBe(crumbs);
  });
});

describe("filter chips", () => {
  it("removes one value of a multi-value filter", () => {
    expect(removeFilterValue({ status: ["A", "B"], q: "x" }, "status", "B")).toEqual({
      status: ["A"],
      q: "x",
    });
    expect(removeFilterValue({ status: ["A"] }, "status", "A")).toEqual({});
    expect(removeFilterValue({ status: "A" }, "status", "A")).toEqual({});
  });

  it("derives chips from field definitions", () => {
    expect(
      deriveFilterChips(
        [
          {
            name: "status",
            label: "Status",
            options: [
              { value: "A", label: "Active" },
              { value: "B", label: "Blocked" },
            ],
          },
          { name: "from", label: "From" },
        ],
        { status: ["A", "B"], from: "2026-01-01", query: "x" },
      ),
    ).toEqual([
      { key: "status", value: "A", label: "Status: Active" },
      { key: "status", value: "B", label: "Status: Blocked" },
      { key: "from", value: undefined, label: "From: 2026-01-01" },
    ]);
  });
});
