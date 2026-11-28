import { describe, expect, it } from "vitest";

import {
  isVarianceObservation,
  parseScanObservation,
  recountCampaignTotals,
} from "@/src/modules/assets/lib/asset-verification";

describe("asset-verification helpers", () => {
  it("rejects PENDING as a scan observation", () => {
    expect(parseScanObservation("PENDING")).toBeNull();
    expect(parseScanObservation("OK")).toBe("OK");
    expect(parseScanObservation("DAMAGED")).toBe("DAMAGED");
  });

  it("treats MISSING/DAMAGED/UNEXPECTED as variance", () => {
    expect(isVarianceObservation("OK")).toBe(false);
    expect(isVarianceObservation("MISSING")).toBe(true);
    expect(isVarianceObservation("DAMAGED")).toBe(true);
    expect(isVarianceObservation("UNEXPECTED")).toBe(true);
  });

  it("recounts observed and variance without mutating register semantics", () => {
    expect(
      recountCampaignTotals(["PENDING", "OK", "MISSING", "DAMAGED", "UNEXPECTED"]),
    ).toEqual({ observedCount: 4, varianceCount: 3 });
  });
});
