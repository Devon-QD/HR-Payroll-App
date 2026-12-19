import { describe, expect, it } from "vitest";

import { planReservation, settledStatus, stillToHold, type BalanceOption } from "@/src/modules/inventory/lib/requests";

const opt = (locationId: string, available: number, extra: Partial<BalanceOption> = {}): BalanceOption => ({ locationId, batchId: null, available, expiresOn: null, locationName: locationId, ...extra });

describe("planReservation", () => {
  it("takes from the requested place first, then the fullest", () => {
    expect(planReservation(5000, [opt("store", 9000), opt("office", 2000), opt("annex", 1000)], "office")).toEqual([
      { locationId: "office", batchId: null, quantity: 2000 },
      { locationId: "store", batchId: null, quantity: 3000 },
    ]);
  });
  it("takes the batch that expires first", () => {
    const plan = planReservation(3000, [opt("store", 2000, { batchId: "late", expiresOn: "2028-01-01" }), opt("store", 2000, { batchId: "soon", expiresOn: "2027-02-01" })], null);
    expect(plan.map((p) => [p.batchId, p.quantity])).toEqual([["soon", 2000], ["late", 1000]]);
  });
  it("holds only what is available, so it can come out short", () => {
    expect(planReservation(5000, [opt("store", 1000), opt("office", 0)], null)).toEqual([{ locationId: "store", batchId: null, quantity: 1000 }]);
    expect(planReservation(0, [opt("store", 1000)], null)).toEqual([]);
  });
});

describe("stillToHold and settledStatus", () => {
  it("counts what is given out and already held", () => {
    expect(stillToHold({ quantity: 5000, issued: 1000, held: 2000 })).toBe(2000);
    expect(stillToHold({ quantity: 5000, issued: 5000, held: 0 })).toBe(0);
  });
  it("is issued only when every line is given out", () => {
    expect(settledStatus([{ quantity: 2000, issued: 2000 }, { quantity: 1000, issued: 0 }])).toBe("APPROVED");
    expect(settledStatus([{ quantity: 2000, issued: 2000 }])).toBe("ISSUED");
  });
});
