import { describe, expect, it } from "vitest";

import {
  assessLeaveCycleContractAlignment,
  leaveCycleNeedsContractRealignment,
} from "./leave-cycle-contract-alignment";

describe("assessLeaveCycleContractAlignment", () => {
  it("flags Kemba-style stale 6M cycle while contract runs to 2029", () => {
    const result = assessLeaveCycleContractAlignment({
      cycleStart: "2026-06-08",
      cycleEnd: "2026-12-07",
      contractStartDate: "2026-06-08",
      contractEndDate: "2029-06-07",
      probationEndDate: "2026-12-08",
    });

    expect(result.aligned).toBe(false);
    expect(result.cycleShorterThanContract).toBe(true);
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        "cycle_shorter_than_contract",
        "matches_legacy_6m_end",
        "matches_day_before_probation",
      ]),
    );
    expect(result.expectedCycleEnd).toBe("2029-06-07");
    expect(leaveCycleNeedsContractRealignment({
      cycleStart: "2026-06-08",
      cycleEnd: "2026-12-07",
      contractStartDate: "2026-06-08",
      contractEndDate: "2029-06-07",
      probationEndDate: "2026-12-08",
    })).toBe(true);
  });

  it("treats cycle matching contract end as aligned even during probation", () => {
    const result = assessLeaveCycleContractAlignment({
      cycleStart: "2026-06-08",
      cycleEnd: "2029-06-07",
      contractStartDate: "2026-06-08",
      contractEndDate: "2029-06-07",
      probationEndDate: "2026-12-08",
    });

    expect(result.aligned).toBe(true);
    expect(result.reasons).toEqual([]);
    expect(leaveCycleNeedsContractRealignment({
      cycleStart: "2026-06-08",
      cycleEnd: "2029-06-07",
      contractStartDate: "2026-06-08",
      contractEndDate: "2029-06-07",
      probationEndDate: "2026-12-08",
    })).toBe(false);
  });

  it("does not treat probation itself as the expected leave cycle end", () => {
    const result = assessLeaveCycleContractAlignment({
      cycleStart: "2026-06-08",
      cycleEnd: "2026-12-08",
      contractStartDate: "2026-06-08",
      contractEndDate: "2029-06-07",
      probationEndDate: "2026-12-08",
    });

    expect(result.aligned).toBe(false);
    expect(result.expectedCycleEnd).toBe("2029-06-07");
    expect(result.reasons).toContain("cycle_shorter_than_contract");
    expect(result.reasons).not.toContain("matches_day_before_probation");
  });
});
