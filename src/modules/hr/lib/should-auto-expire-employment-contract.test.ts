import { describe, expect, it } from "vitest";

import {
  isLiveCurrentEmploymentContract,
  shouldAutoExpireEmploymentContract,
} from "@/src/modules/hr/lib/should-auto-expire-employment-contract";

describe("shouldAutoExpireEmploymentContract", () => {
  const today = new Date("2026-10-05T12:00:00.000Z");

  it("expires ACTIVE contracts whose end date is before today UTC", () => {
    expect(
      shouldAutoExpireEmploymentContract({
        status: "ACTIVE",
        isCurrent: true,
        endDate: new Date("2026-10-04T00:00:00.000Z"),
        asOf: today,
      }),
    ).toBe(true);
  });

  it("expires SUPERSEDED contracts whose end date has passed", () => {
    expect(
      shouldAutoExpireEmploymentContract({
        status: "SUPERSEDED",
        isCurrent: false,
        endDate: new Date("2026-09-30T00:00:00.000Z"),
        asOf: today,
      }),
    ).toBe(true);
  });

  it("keeps ACTIVE contracts that end today", () => {
    expect(
      shouldAutoExpireEmploymentContract({
        status: "ACTIVE",
        isCurrent: true,
        endDate: new Date("2026-10-05T00:00:00.000Z"),
        asOf: today,
      }),
    ).toBe(false);
  });

  it("ignores open-ended, terminated, and already-expired contracts", () => {
    expect(
      shouldAutoExpireEmploymentContract({
        status: "ACTIVE",
        endDate: null,
        asOf: today,
      }),
    ).toBe(false);

    expect(
      shouldAutoExpireEmploymentContract({
        status: "TERMINATED",
        endDate: new Date("2026-10-01T00:00:00.000Z"),
        asOf: today,
      }),
    ).toBe(false);

    expect(
      shouldAutoExpireEmploymentContract({
        status: "EXPIRED",
        endDate: new Date("2026-10-01T00:00:00.000Z"),
        asOf: today,
      }),
    ).toBe(false);
  });
});

describe("isLiveCurrentEmploymentContract", () => {
  it("requires both isCurrent and ACTIVE status", () => {
    expect(
      isLiveCurrentEmploymentContract({
        status: "ACTIVE",
        isCurrent: true,
      }),
    ).toBe(true);

    expect(
      isLiveCurrentEmploymentContract({
        status: "EXPIRED",
        isCurrent: true,
      }),
    ).toBe(false);

    expect(
      isLiveCurrentEmploymentContract({
        status: "ACTIVE",
        isCurrent: false,
      }),
    ).toBe(false);
  });
});
