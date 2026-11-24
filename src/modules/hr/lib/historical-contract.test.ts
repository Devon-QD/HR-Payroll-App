import { describe, expect, it } from "vitest";

import {
  isContractInForceOn,
  isFutureStartContract,
  isHistoricalEndedContract,
} from "@/src/modules/hr/lib/historical-contract";

describe("isHistoricalEndedContract", () => {
  it("returns false when there is no end date", () => {
    expect(isHistoricalEndedContract(null)).toBe(false);
  });

  it("returns true when end date is before today UTC", () => {
    expect(isHistoricalEndedContract(new Date("2020-01-01T12:00:00.000Z"))).toBe(
      true,
    );
  });

  it("returns false when end date is today or later", () => {
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    tomorrow.setUTCHours(12, 0, 0, 0);

    expect(isHistoricalEndedContract(tomorrow)).toBe(false);
  });
});

describe("isFutureStartContract", () => {
  it("is true when start is after as-of day", () => {
    expect(
      isFutureStartContract(
        new Date("2026-10-19T12:00:00.000Z"),
        new Date("2026-10-06T15:00:00.000Z"),
      ),
    ).toBe(true);
  });

  it("is false when start is today or earlier", () => {
    expect(
      isFutureStartContract(
        new Date("2026-10-06T12:00:00.000Z"),
        new Date("2026-10-06T15:00:00.000Z"),
      ),
    ).toBe(false);
  });
});

describe("isContractInForceOn", () => {
  it("covers inclusive start and end", () => {
    expect(
      isContractInForceOn({
        startDate: new Date("2026-10-01T12:00:00.000Z"),
        endDate: new Date("2026-10-09T12:00:00.000Z"),
        asOf: new Date("2026-10-06T15:00:00.000Z"),
      }),
    ).toBe(true);

    expect(
      isContractInForceOn({
        startDate: new Date("2026-10-19T12:00:00.000Z"),
        endDate: new Date("2029-10-18T12:00:00.000Z"),
        asOf: new Date("2026-10-06T15:00:00.000Z"),
      }),
    ).toBe(false);
  });
});
