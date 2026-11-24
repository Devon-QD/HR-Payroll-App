import { describe, expect, it } from "vitest";

import { collapseSamePeriodContractHistory } from "@/src/modules/hr/lib/collapse-same-period-contract-history";

describe("collapseSamePeriodContractHistory", () => {
  it("hides a source contract when an amendment covers the same dates", () => {
    expect(
      collapseSamePeriodContractHistory([
        {
          id: "tip",
          sourceContractId: "root",
          startDate: "2026-07-01",
          endDate: "2026-09-30",
          jobTitle: "Business Operations Assistant I (BOA I)",
        },
        {
          id: "root",
          sourceContractId: null,
          startDate: "2026-07-01",
          endDate: "2026-09-30",
          jobTitle: "Business Operation Assistant",
        },
      ]).map((row) => row.id),
    ).toEqual(["tip"]);
  });

  it("keeps both rows when the amendment covers a different period", () => {
    expect(
      collapseSamePeriodContractHistory([
        {
          id: "renewal",
          sourceContractId: "root",
          startDate: "2026-10-01",
          endDate: "2026-12-31",
        },
        {
          id: "root",
          sourceContractId: null,
          startDate: "2026-07-01",
          endDate: "2026-09-30",
        },
      ]).map((row) => row.id),
    ).toEqual(["renewal", "root"]);
  });

  it("collapses a same-period chain to the latest tip", () => {
    expect(
      collapseSamePeriodContractHistory([
        {
          id: "c3",
          sourceContractId: "c2",
          startDate: "2026-07-01",
          endDate: "2026-09-30",
        },
        {
          id: "c2",
          sourceContractId: "c1",
          startDate: "2026-07-01",
          endDate: "2026-09-30",
        },
        {
          id: "c1",
          sourceContractId: null,
          startDate: "2026-07-01",
          endDate: "2026-09-30",
        },
      ]).map((row) => row.id),
    ).toEqual(["c3"]);
  });
});
