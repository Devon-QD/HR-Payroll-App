import { describe, expect, it } from "vitest";

import {
  assetDisplayName,
  assetDisplayTag,
  mapEmployeeAssignedAsset,
  mapEmployeeAssignedAssets,
  type EmployeeAssignedAssetSource,
} from "@/src/modules/assets/lib/employee-assigned-asset";

function source(
  overrides: Partial<EmployeeAssignedAssetSource> = {},
): EmployeeAssignedAssetSource {
  return {
    id: "asset-1",
    assetNumber: "AST-001",
    assetTag: "TAG-9",
    manufacturer: "Lenovo",
    modelName: "T14",
    status: "ASSIGNED",
    condition: "GOOD",
    assignedEmployeeId: "emp-1",
    locationId: null,
    assignments: [
      {
        id: "asg-1",
        assignmentType: "ISSUE",
        assignedAt: new Date("2026-01-15T12:00:00.000Z"),
        expectedReturnAt: null,
      },
    ],
    ...overrides,
  };
}

describe("assetDisplayName / assetDisplayTag", () => {
  it("joins manufacturer and model for the name", () => {
    expect(
      assetDisplayName({
        manufacturer: "Apple",
        modelName: "MacBook Pro",
        assetNumber: "AST-1",
      }),
    ).toBe("Apple MacBook Pro");
  });

  it("falls back to assetNumber when product fields are empty", () => {
    expect(
      assetDisplayName({
        manufacturer: null,
        modelName: null,
        assetNumber: "AST-1",
      }),
    ).toBe("AST-1");
  });

  it("prefers a non-blank assetTag for the tag column", () => {
    expect(
      assetDisplayTag({ assetTag: "  LAP-22  ", assetNumber: "AST-1" }),
    ).toBe("LAP-22");
    expect(assetDisplayTag({ assetTag: null, assetNumber: "AST-1" })).toBe(
      "AST-1",
    );
    expect(assetDisplayTag({ assetTag: "   ", assetNumber: "AST-1" })).toBe(
      "AST-1",
    );
  });
});

describe("mapEmployeeAssignedAsset", () => {
  it("maps display + custody fields for return", () => {
    const mapped = mapEmployeeAssignedAsset(source());
    expect(mapped).toEqual({
      id: "asset-1",
      tag: "TAG-9",
      assetNumber: "AST-001",
      assetTag: "TAG-9",
      name: "Lenovo T14",
      status: "ASSIGNED",
      condition: "GOOD",
      assignedEmployeeId: "emp-1",
      locationId: null,
      openAssignment: {
        id: "asg-1",
        assignmentType: "ISSUE",
        assignedAt: "2026-01-15T12:00:00.000Z",
        expectedReturnAt: null,
      },
    });
  });

  it("serializes loan expectedReturnAt as a date-only ISO", () => {
    const mapped = mapEmployeeAssignedAsset(
      source({
        assignments: [
          {
            id: "asg-loan",
            assignmentType: "LOAN",
            assignedAt: new Date("2026-03-01T08:00:00.000Z"),
            expectedReturnAt: new Date("2026-03-31T00:00:00.000Z"),
          },
        ],
      }),
    );
    expect(mapped?.openAssignment).toMatchObject({
      assignmentType: "LOAN",
      expectedReturnAt: "2026-03-31",
    });
  });

  it("allows null openAssignment when pointer exists without a row", () => {
    const mapped = mapEmployeeAssignedAsset(source({ assignments: [] }));
    expect(mapped?.openAssignment).toBeNull();
    expect(mapped?.assignedEmployeeId).toBe("emp-1");
  });

  it("drops rows that no longer have an assignee pointer", () => {
    expect(
      mapEmployeeAssignedAsset(source({ assignedEmployeeId: null })),
    ).toBeNull();
  });

  it("filters nulls when mapping a list", () => {
    const rows = mapEmployeeAssignedAssets([
      source(),
      source({ id: "asset-2", assignedEmployeeId: null }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe("asset-1");
  });
});
