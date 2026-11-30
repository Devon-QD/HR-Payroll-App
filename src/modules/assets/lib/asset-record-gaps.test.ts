import { describe, expect, it } from "vitest";

import { assetRecordGaps } from "./asset-record-gaps";

describe("asset record gaps", () => {
  it("flags a blank asset tag and a missing storage location", () => {
    expect(
      assetRecordGaps({
        assetTag: "  ",
        locationId: null,
        status: "AVAILABLE",
        assignedEmployeeId: null,
      }),
    ).toEqual([
      { key: "assetTag", label: "Asset tag" },
      { key: "location", label: "Location" },
    ]);
  });

  it("does not treat a person's custody as a missing location", () => {
    expect(
      assetRecordGaps({
        assetTag: "TAG-1",
        locationId: null,
        status: "ASSIGNED",
        assignedEmployeeId: "emp_1",
      }),
    ).toEqual([]);
  });

  it("does not ask for a location after disposal", () => {
    expect(
      assetRecordGaps({
        assetTag: null,
        locationId: null,
        status: "LOST",
        assignedEmployeeId: null,
      }),
    ).toEqual([{ key: "assetTag", label: "Asset tag" }]);
  });
});
