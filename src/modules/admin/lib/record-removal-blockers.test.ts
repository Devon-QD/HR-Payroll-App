import { describe, expect, it } from "vitest";

import {
  appraisalRoundBlockers,
  bankBlockers,
  locationBlockers,
  stockItemBlockers,
  type LocationUseCounts,
} from "@/src/modules/admin/lib/record-removal-blockers";

const NO_LOCATION_USE: LocationUseCounts = {
  children: 0,
  custodyRecords: 0,
  redirects: 0,
  stockBalances: 0,
  stockIssuedTo: 0,
  stockMovementLines: 0,
  stocktakeLines: 0,
  stockCounts: 0,
  stockRequests: 0,
  stockReservations: 0,
  registryRecords: 0,
};

describe("appraisalRoundBlockers", () => {
  it("allows a round of drafts only", () => {
    expect(appraisalRoundBlockers(0)).toEqual([]);
  });

  it("refuses when an appraisal was submitted, signed or completed", () => {
    expect(appraisalRoundBlockers(1)).toEqual([
      "1 appraisal in this round has been submitted, signed or completed, and it is kept as a record. Close the round instead.",
    ]);
    expect(appraisalRoundBlockers(3)[0]).toContain("3 appraisals in this round have been submitted");
  });
});

describe("bankBlockers", () => {
  it("allows an unused bank", () => {
    expect(bankBlockers({ bankAccounts: 0, paymentRecords: 0, pendingChangeRequests: 0 })).toEqual([]);
  });

  it("names every kind of use with counts and offers switching off", () => {
    expect(bankBlockers({ bankAccounts: 12, paymentRecords: 1, pendingChangeRequests: 2 })).toEqual([
      "It is still used by 12 employee bank accounts, 1 payment record and 2 bank change requests. Switch it off instead, so nobody can choose it for new accounts.",
    ]);
    expect(bankBlockers({ bankAccounts: 1, paymentRecords: 0, pendingChangeRequests: 0 })[0]).toContain(
      "used by 1 employee bank account.",
    );
  });
});

describe("locationBlockers", () => {
  it("allows an unused location", () => {
    expect(locationBlockers(NO_LOCATION_USE)).toEqual([]);
  });

  it("only asks to move child locations when that is all", () => {
    expect(locationBlockers({ ...NO_LOCATION_USE, children: 2 })).toEqual([
      "It has 2 locations inside it. Delete or move those first.",
    ]);
  });

  it("names stock and registry use with counts", () => {
    const reasons = locationBlockers({
      ...NO_LOCATION_USE,
      stockBalances: 3,
      stockMovementLines: 10,
      stockIssuedTo: 1,
      stocktakeLines: 4,
      stockCounts: 1,
      stockRequests: 2,
      stockReservations: 1,
      registryRecords: 5,
      custodyRecords: 1,
      redirects: 1,
    });
    expect(reasons).toEqual([
      "It holds stock records for 3 items.",
      "It is still used by 1 custody record, 1 merge redirect, 10 stock movements, 1 stock issue, 4 stock count lines, 1 stock count, 2 stock requests, 1 stock set aside and 5 registry records.",
      "Switch it off instead, so its history stays.",
    ]);
  });
});

describe("stockItemBlockers", () => {
  const none = { movementLines: 0, mergedFrom: 0, requestLines: 0, stocktakeLines: 0, balances: 0 };

  it("allows an item nothing uses", () => {
    expect(stockItemBlockers(none)).toEqual([]);
  });

  it("refuses when a stock request or count names the item", () => {
    expect(stockItemBlockers({ ...none, requestLines: 2 })).toEqual([
      "This item is still used by 2 stock request lines. Archive it instead, so its history stays.",
    ]);
    expect(stockItemBlockers({ ...none, stocktakeLines: 1, balances: 1 })[0]).toBe(
      "This item is still used by 1 stock count line and 1 stock record. Archive it instead, so its history stays.",
    );
  });

  it("keeps the movement and merge checks", () => {
    expect(stockItemBlockers({ ...none, movementLines: 4, mergedFrom: 1 })[0]).toBe(
      "This item is still used by 4 stock movements and 1 merged item. Archive it instead, so its history stays.",
    );
  });
});
