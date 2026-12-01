import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DataTable, type DataTableColumn } from "./data-table";
import { Pagination } from "./pagination";

type Row = { id: string; name: string; dept: string };

const rows: Row[] = [
  { id: "1", name: "Ada", dept: "Finance" },
  { id: "2", name: "Ben", dept: "HR" },
];

const columns: DataTableColumn<Row>[] = [
  { id: "name", header: "Name", sortKey: "name", cell: (r) => r.name },
  { id: "dept", header: "Department", sortKey: "department", defaultOrder: "desc", cell: (r) => r.dept },
  { id: "plain", header: "Plain", cell: () => "x" },
];

const url = {
  basePath: "/people",
  params: { status: "ACTIVE", sort: "name", order: "asc", page: "2" },
};

function render(extra: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(DataTable<Row>, {
      columns,
      rows,
      getRowId: (r: Row) => r.id,
      rowHref: (r: Row) => `/people/employees/${r.id}`,
      rowLabel: (r: Row) => `View ${r.name}`,
      url,
      sort: { field: "name", order: "asc" },
      ...extra,
    }),
  ).replaceAll("&amp;", "&");
}

describe("DataTable", () => {
  it("binds sortable headers to URL params and resets the page", () => {
    const html = render();
    // Active column flips; inactive column starts in its default order.
    expect(html).toContain('href="/people?status=ACTIVE&sort=name&order=desc"');
    expect(html).toContain('href="/people?status=ACTIVE&sort=department&order=desc"');
    expect(html).toContain('aria-sort="ascending"');
    expect(html).toContain('aria-sort="none"');
    // Unsortable column is plain text.
    expect(html).not.toContain("sort=plain");
  });

  it("links rows to the record with ?from= carrying the list URL (incl. page)", () => {
    const html = render();
    expect(html).toContain(
      'href="/people/employees/1?from=%2Fpeople%3Fstatus%3DACTIVE%26sort%3Dname%26order%3Dasc%26page%3D2"',
    );
    expect(html).toContain('aria-label="View Ada"');
  });

  it("renders the empty state instead of a table", () => {
    const html = render({ rows: [], empty: "Nobody here" });
    expect(html).toContain("Nobody here");
    expect(html).not.toContain("<table");
  });

  it("renders cards for small screens from the same columns", () => {
    const html = render();
    expect(html).toContain("md:hidden");
    expect(html).toContain("<dt");
  });
});

describe("Pagination", () => {
  it("links pages with filters and sort kept", () => {
    const html = renderToStaticMarkup(
      createElement(Pagination, { url, page: 2, totalPages: 5, total: 120, pageSize: 25, itemLabel: "person", itemLabelPlural: "people" }),
    ).replaceAll("&amp;", "&");
    expect(html).toContain("Showing 26–50 of 120 people");
    expect(html).toContain('href="/people?status=ACTIVE&sort=name&order=asc"'); // page 1
    expect(html).toContain('href="/people?status=ACTIVE&sort=name&order=asc&page=3"');
    expect(html).toContain('aria-current="page"');
  });
});
