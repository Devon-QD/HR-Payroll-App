import { describe, expect, it } from "vitest";

import { seatHoldersByLiveContract } from "@/src/modules/hr/lib/organization-chart-contract-seating";

describe("seatHoldersByLiveContract", () => {
  it("seats the holder under the live contract position when assignment disagrees", () => {
    const result = seatHoldersByLiveContract({
      assignments: [
        {
          assignmentId: "a1",
          assignmentPositionId: "boa",
          employeeId: "e1",
          employeeNumber: "14",
          employeeName: "Jaden Baird",
          preferredName: null,
          isActing: false,
          assignmentType: "TRANSFER",
          startDate: "2026-10-01",
          reportsToPositionId: null,
        },
      ],
      contractsByEmployeeId: new Map([
        [
          "e1",
          {
            employeeId: "e1",
            positionId: "ca",
            jobTitle: "Clerical Assistant",
            jobDescriptionTitle: "Clerical Assistant",
            positionTitle: "Clerical Assistant",
          },
        ],
      ]),
      positionTitleById: new Map([
        ["boa", "Business Operation Assistant"],
        ["ca", "Clerical Assistant"],
      ]),
    });

    expect(result.holdersByPositionId.get("boa")).toBeUndefined();
    expect(result.holdersByPositionId.get("ca")).toHaveLength(1);
    expect(result.holdersByPositionId.get("ca")![0]!.contractSeatMismatch).toBe(
      true,
    );
    expect(result.mismatches).toHaveLength(1);
    expect(result.mismatches[0]!.contractPositionId).toBe("ca");
  });

  it("falls back to assignment seat when the contract has no position", () => {
    const result = seatHoldersByLiveContract({
      assignments: [
        {
          assignmentId: "a1",
          assignmentPositionId: "boa",
          employeeId: "e1",
          employeeNumber: "1",
          employeeName: "Pat",
          preferredName: null,
          isActing: false,
          assignmentType: "PRIMARY",
          startDate: "2026-01-01",
          reportsToPositionId: "mgr",
        },
      ],
      contractsByEmployeeId: new Map([
        [
          "e1",
          {
            employeeId: "e1",
            positionId: null,
            jobTitle: "Helper",
            jobDescriptionTitle: null,
            positionTitle: null,
          },
        ],
      ]),
      positionTitleById: new Map([["boa", "Business Operation Assistant"]]),
    });

    expect(result.holdersByPositionId.get("boa")).toHaveLength(1);
    expect(result.holdersByPositionId.get("boa")![0]!.reportsToPositionId).toBe(
      "mgr",
    );
    expect(result.mismatches).toHaveLength(0);
  });
});
