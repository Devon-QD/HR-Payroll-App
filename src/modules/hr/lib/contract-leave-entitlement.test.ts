import { describe, expect, it } from "vitest";

import {
  calculateContractLeaveEntitlementDays,
  completedServiceMonths,
  entitlementQuantityDelta,
  entitlementRuleMatchesServiceMonths,
  selectGrantRules,
} from "@/src/modules/hr/lib/contract-leave-entitlement";

const start = new Date("2024-01-01T00:00:00.000Z");

describe("calculateContractLeaveEntitlementDays", () => {
  it("keeps a full annual grant when neither proration flag is set", () => {
    expect(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: 15,
        contractStart: start,
        contractEnd: new Date("2024-06-30T00:00:00.000Z"),
        prorate: false,
        prorateFinalYear: false,
      }),
    ).toBe(15);
  });

  it("prorates a short contract from prorateFirstYear only", () => {
    expect(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: 12,
        contractStart: start,
        contractEnd: new Date("2024-06-30T00:00:00.000Z"),
        prorate: true,
      }),
    ).toBe(6);
  });

  it("still caps at one year when final-year proration is off", () => {
    expect(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: 12,
        contractStart: start,
        contractEnd: new Date("2025-06-30T00:00:00.000Z"),
        prorate: true,
        prorateFinalYear: false,
      }),
    ).toBe(12);
  });

  it("prorates the only year when prorateFinalYear is set on a short contract", () => {
    expect(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: 12,
        contractStart: start,
        contractEnd: new Date("2024-06-30T00:00:00.000Z"),
        prorate: false,
        prorateFinalYear: true,
      }),
    ).toBe(6);
  });

  it("adds a prorated final year after each full year", () => {
    expect(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: 12,
        contractStart: start,
        contractEnd: new Date("2025-06-30T00:00:00.000Z"),
        prorate: true,
        prorateFinalYear: true,
      }),
    ).toBe(18);
  });

  it("grants two full years when the contract is exactly 24 months", () => {
    expect(
      calculateContractLeaveEntitlementDays({
        annualEntitlement: 15,
        contractStart: start,
        contractEnd: new Date("2025-12-31T00:00:00.000Z"),
        prorate: true,
        prorateFinalYear: true,
      }),
    ).toBe(30);
  });
});

describe("service-month rule selection", () => {
  it("counts completed months from a service start date", () => {
    expect(
      completedServiceMonths(
        new Date("2024-01-15T00:00:00.000Z"),
        new Date("2024-01-15T00:00:00.000Z"),
      ),
    ).toBe(0);
    expect(
      completedServiceMonths(
        new Date("2024-01-15T00:00:00.000Z"),
        new Date("2025-01-15T00:00:00.000Z"),
      ),
    ).toBe(12);
    expect(
      completedServiceMonths(
        new Date("2024-01-31T00:00:00.000Z"),
        new Date("2024-07-15T00:00:00.000Z"),
      ),
    ).toBe(5);
  });

  it("skips bounds when service months are unknown", () => {
    expect(
      entitlementRuleMatchesServiceMonths(
        { minimumServiceMonths: 24, maximumServiceMonths: 36 },
        null,
      ),
    ).toBe(true);
  });

  it("keeps the highest-priority rule that fits the service window", () => {
    const selected = selectGrantRules(
      [
        {
          leaveTypeId: "vac",
          minimumServiceMonths: 24,
          maximumServiceMonths: null,
          name: "long-service",
        },
        {
          leaveTypeId: "vac",
          minimumServiceMonths: 0,
          maximumServiceMonths: 23,
          name: "starter",
        },
        {
          leaveTypeId: "sick",
          minimumServiceMonths: 0,
          maximumServiceMonths: null,
          name: "sick",
        },
      ],
      6,
    );

    expect(selected.map((rule) => rule.name)).toEqual(["starter", "sick"]);
  });

  it("drops a leave type when every rule is outside the service window", () => {
    expect(
      selectGrantRules(
        [
          {
            leaveTypeId: "vac",
            minimumServiceMonths: 24,
            maximumServiceMonths: null,
          },
        ],
        6,
      ),
    ).toEqual([]);
  });
});

describe("entitlementQuantityDelta", () => {
  it("returns null when the entitlement does not change", () => {
    expect(entitlementQuantityDelta("15.00", "15")).toBeNull();
  });

  it("returns the signed numeric delta", () => {
    expect(entitlementQuantityDelta("15", "22.5")).toBe(7.5);
    expect(entitlementQuantityDelta(15, 10)).toBe(-5);
  });
});
