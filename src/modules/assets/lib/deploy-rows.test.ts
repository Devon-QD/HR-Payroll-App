import { describe, expect, it } from "vitest";

import { parseDeployRows } from "@/src/modules/assets/lib/deploy-rows";

function form(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

describe("parseDeployRows", () => {
  it("reads only ticked rows, to a person or a place, with an optional department", () => {
    const parsed = parseDeployRows(
      form({
        assignedAt: "2026-12-19",
        notes: " Second floor ",
        "row.a1.on": "1",
        "row.a1.kind": "employee",
        "row.a1.employeeId": "e1",
        "row.a1.departmentId": "d1",
        "row.a2.on": "1",
        "row.a2.kind": "location",
        "row.a2.locationId": "l1",
        "row.a2.employeeId": "ignored",
        "row.a3.kind": "employee",
        "row.a3.employeeId": "e3",
      }),
    );
    expect(parsed).toEqual({
      ok: true,
      assignedAt: new Date("2026-12-19T00:00:00.000Z"),
      notes: "Second floor",
      rows: [
        { assetId: "a1", kind: "employee", employeeId: "e1", locationId: null, departmentId: "d1" },
        { assetId: "a2", kind: "location", employeeId: null, locationId: "l1", departmentId: undefined },
      ],
    });
  });

  it("refuses nothing ticked, a missing date, or a ticked row with no one chosen", () => {
    expect(parseDeployRows(form({ assignedAt: "2026-12-19" }))).toMatchObject({ ok: false, message: "Tick at least one machine to deploy." });
    expect(parseDeployRows(form({ "row.a1.on": "1", "row.a1.employeeId": "e1" }))).toMatchObject({ ok: false, message: "Enter the date they were deployed." });
    expect(parseDeployRows(form({ assignedAt: "2026-12-19", "row.a1.on": "1", "row.a1.kind": "location" }))).toMatchObject({ ok: false, message: "Choose a place for every ticked machine, or untick it." });
  });
});
