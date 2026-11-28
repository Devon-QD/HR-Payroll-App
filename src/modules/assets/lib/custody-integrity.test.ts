import { describe, expect, it, vi } from "vitest";

import {
  buildCustodyIntegrityReport,
  checkCustodyIntegrity,
  findKitNestingIssues,
  findMultipleOpenAssignments,
  findOpenAssignmentCustodianXorIssues,
} from "./custody-integrity";

describe("findMultipleOpenAssignments", () => {
  it("returns no issues when each asset has at most one open row", () => {
    expect(
      findMultipleOpenAssignments([
        {
          id: "a1",
          assetId: "asset-1",
          assetNumber: "AST-1",
          employeeId: "e1",
          locationId: null,
        },
        {
          id: "a2",
          assetId: "asset-2",
          assetNumber: "AST-2",
          employeeId: null,
          locationId: "loc-1",
        },
      ]),
    ).toEqual([]);
  });

  it("flags assets with two open assignments", () => {
    const issues = findMultipleOpenAssignments([
      {
        id: "a1",
        assetId: "asset-1",
        assetNumber: "AST-1",
        employeeId: "e1",
        locationId: null,
      },
      {
        id: "a2",
        assetId: "asset-1",
        assetNumber: "AST-1",
        employeeId: "e2",
        locationId: null,
      },
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      code: "MULTIPLE_OPEN_ASSIGNMENTS",
      assetId: "asset-1",
      relatedIds: ["a1", "a2"],
    });
  });
});

describe("findOpenAssignmentCustodianXorIssues", () => {
  it("flags both-custodian and neither-custodian open rows", () => {
    const issues = findOpenAssignmentCustodianXorIssues([
      {
        id: "both",
        assetId: "x",
        employeeId: "e1",
        locationId: "loc-1",
      },
      {
        id: "neither",
        assetId: "y",
        employeeId: null,
        locationId: null,
      },
      {
        id: "ok",
        assetId: "z",
        employeeId: "e2",
        locationId: null,
      },
    ]);
    expect(issues.map((issue) => issue.code).sort()).toEqual([
      "OPEN_ASSIGNMENT_BOTH_CUSTODIANS",
      "OPEN_ASSIGNMENT_NO_CUSTODIAN",
    ]);
  });
});

describe("findKitNestingIssues", () => {
  it("accepts a flat one-level kit", () => {
    expect(
      findKitNestingIssues([
        { id: "desktop", assetNumber: "AST-1", parentAssetId: null },
        { id: "monitor", assetNumber: "AST-2", parentAssetId: "desktop" },
      ]),
    ).toEqual([]);
  });

  it("flags a grandchild pairing", () => {
    const issues = findKitNestingIssues([
      { id: "a", assetNumber: "A", parentAssetId: null },
      { id: "b", assetNumber: "B", parentAssetId: "a" },
      { id: "c", assetNumber: "C", parentAssetId: "b" },
    ]);
    expect(issues.some((issue) => issue.assetId === "c")).toBe(true);
    expect(issues.some((issue) => issue.assetId === "b")).toBe(true);
  });
});

describe("buildCustodyIntegrityReport / checkCustodyIntegrity", () => {
  it("is ok when there are no violations", () => {
    const report = buildCustodyIntegrityReport({
      openAssignments: [
        {
          id: "a1",
          assetId: "asset-1",
          assetNumber: "AST-1",
          employeeId: "e1",
          locationId: null,
        },
      ],
      kitAssets: [
        { id: "asset-1", assetNumber: "AST-1", parentAssetId: null },
        { id: "asset-2", assetNumber: "AST-2", parentAssetId: "asset-1" },
      ],
    });
    expect(report.ok).toBe(true);
    expect(report.issueCount).toBe(0);
  });

  it("loads rows from a prisma-like client", async () => {
    const db = {
      assetAssignment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: "dup-1",
            assetId: "asset-1",
            employeeId: "e1",
            locationId: null,
            asset: { assetNumber: "AST-1" },
          },
          {
            id: "dup-2",
            assetId: "asset-1",
            employeeId: "e2",
            locationId: null,
            asset: { assetNumber: "AST-1" },
          },
        ]),
      },
      asset: {
        findMany: vi.fn().mockResolvedValue([
          { id: "asset-1", assetNumber: "AST-1", parentAssetId: null },
        ]),
      },
    };

    const report = await checkCustodyIntegrity(db);
    expect(report.ok).toBe(false);
    expect(report.issues[0]?.code).toBe("MULTIPLE_OPEN_ASSIGNMENTS");
    expect(db.assetAssignment.findMany).toHaveBeenCalled();
    expect(db.asset.findMany).toHaveBeenCalled();
  });
});
