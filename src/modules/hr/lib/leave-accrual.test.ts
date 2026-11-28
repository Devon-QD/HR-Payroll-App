import { describe, expect, it } from "vitest";

import {
  applyAccrualQuantity,
  carryForwardExpiryOn,
  isAutomatedAccrualMethod,
  isCarryForwardExpired,
  leaveAccrualPeriodKey,
  leaveAccrualReferenceId,
  planCarryForward,
  resolveAccrualQuantity,
  usesUpfrontEntitlementGrant,
} from "@/src/modules/hr/lib/leave-accrual";

describe("isAutomatedAccrualMethod", () => {
  it("flags monthly and per-pay-period only", () => {
    expect(isAutomatedAccrualMethod("MONTHLY")).toBe(true);
    expect(isAutomatedAccrualMethod("PER_PAY_PERIOD")).toBe(true);
    expect(isAutomatedAccrualMethod("ANNUAL_GRANT")).toBe(false);
    expect(isAutomatedAccrualMethod("MANUAL")).toBe(false);
    expect(isAutomatedAccrualMethod("NONE")).toBe(false);
    expect(usesUpfrontEntitlementGrant("ANNUAL_GRANT")).toBe(true);
    expect(usesUpfrontEntitlementGrant("MONTHLY")).toBe(false);
  });
});

describe("leaveAccrualPeriodKey", () => {
  it("uses YYYY-MM for monthly", () => {
    expect(
      leaveAccrualPeriodKey("MONTHLY", new Date("2026-03-15T12:00:00.000Z")),
    ).toBe("2026-03");
  });

  it("splits per-pay-period into H1/H2", () => {
    expect(
      leaveAccrualPeriodKey(
        "PER_PAY_PERIOD",
        new Date("2026-03-14T12:00:00.000Z"),
      ),
    ).toBe("2026-03-H1");
    expect(
      leaveAccrualPeriodKey(
        "PER_PAY_PERIOD",
        new Date("2026-03-15T12:00:00.000Z"),
      ),
    ).toBe("2026-03-H2");
  });
});

describe("resolveAccrualQuantity", () => {
  it("prefers explicit accrualAmount", () => {
    expect(
      resolveAccrualQuantity({
        method: "MONTHLY",
        annualEntitlement: 24,
        accrualAmount: 1.5,
      }),
    ).toBe(1.5);
  });

  it("divides annual entitlement by 12 or 24", () => {
    expect(
      resolveAccrualQuantity({
        method: "MONTHLY",
        annualEntitlement: 24,
        accrualAmount: null,
      }),
    ).toBe(2);
    expect(
      resolveAccrualQuantity({
        method: "PER_PAY_PERIOD",
        annualEntitlement: 24,
        accrualAmount: null,
      }),
    ).toBe(1);
  });
});

describe("applyAccrualQuantity", () => {
  it("posts full quantity when under the cap", () => {
    expect(
      applyAccrualQuantity({
        availableBalance: 4,
        accrued: 4,
        quantity: 2,
        maximumBalance: 20,
      }),
    ).toEqual({
      postedQuantity: 2,
      nextAccrued: 6,
      nextAvailable: 6,
      capped: false,
    });
  });

  it("caps against maximumBalance", () => {
    expect(
      applyAccrualQuantity({
        availableBalance: 9,
        accrued: 9,
        quantity: 2,
        maximumBalance: 10,
      }),
    ).toEqual({
      postedQuantity: 1,
      nextAccrued: 10,
      nextAvailable: 10,
      capped: true,
    });
  });

  it("posts zero when already at the cap (idempotent no-op amount)", () => {
    expect(
      applyAccrualQuantity({
        availableBalance: 10,
        accrued: 10,
        quantity: 2,
        maximumBalance: 10,
      }).postedQuantity,
    ).toBe(0);
  });
});

describe("planCarryForward", () => {
  it("expires everything when carry-forward is disabled", () => {
    expect(
      planCarryForward({
        availableBalance: 5,
        carryForwardAllowed: false,
        carryForwardLimit: 10,
      }),
    ).toEqual({ carryQuantity: 0, expireQuantity: 5 });
  });

  it("respects the carry-forward limit", () => {
    expect(
      planCarryForward({
        availableBalance: 8,
        carryForwardAllowed: true,
        carryForwardLimit: 3,
      }),
    ).toEqual({ carryQuantity: 3, expireQuantity: 5 });
  });

  it("carries the full remainder when no limit is set", () => {
    expect(
      planCarryForward({
        availableBalance: 4.5,
        carryForwardAllowed: true,
        carryForwardLimit: null,
      }),
    ).toEqual({ carryQuantity: 4.5, expireQuantity: 0 });
  });
});

describe("carry-forward expiry helpers", () => {
  it("computes expiry from cycle start", () => {
    expect(
      carryForwardExpiryOn(new Date("2026-01-01T00:00:00.000Z"), 90)
        .toISOString()
        .slice(0, 10),
    ).toBe("2026-04-01");
  });

  it("detects expired carry-forward", () => {
    expect(
      isCarryForwardExpired({
        cycleStart: new Date("2026-01-01T00:00:00.000Z"),
        carryForwardExpiryDays: 30,
        asOf: new Date("2026-01-31T00:00:00.000Z"),
      }),
    ).toBe(true);
    expect(
      isCarryForwardExpired({
        cycleStart: new Date("2026-01-01T00:00:00.000Z"),
        carryForwardExpiryDays: 30,
        asOf: new Date("2026-01-30T00:00:00.000Z"),
      }),
    ).toBe(false);
  });
});

describe("leaveAccrualReferenceId", () => {
  it("is stable for idempotent ledger keys", () => {
    expect(leaveAccrualReferenceId("bal-1", "2026-03")).toBe("bal-1:2026-03");
    expect(leaveAccrualReferenceId("bal-1", "2026-03")).toBe(
      leaveAccrualReferenceId("bal-1", "2026-03"),
    );
  });
});
