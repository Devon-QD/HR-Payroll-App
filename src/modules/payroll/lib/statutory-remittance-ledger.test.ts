import { describe, expect, it } from "vitest";

import {
  buildRemittanceLedgerViews,
  canCorrectRemittancePaidFiled,
  canMarkRemittancePaidFiled,
  canMarkRemittancePrepared,
  isRemittanceAgencySatisfied,
  isRemittanceLedgerComplete,
  remittanceAgencyAmountsFromTotals,
  remittanceLedgerStatusLabel,
} from "./statutory-remittance-ledger";

describe("remittanceAgencyAmountsFromTotals", () => {
  it("sums NIS EE+ER and maps BIR/NIB/Health agencies", () => {
    const amounts = remittanceAgencyAmountsFromTotals([
      {
        currency: "TTD",
        paye: 1000,
        nisEmployee: 200,
        nisEmployer: 300,
        health: 50,
        totalRemittance: 1550,
      },
    ]);
    expect(amounts).toEqual([
      { agency: "PAYE", amountDue: 1000, currencyCode: "TTD" },
      { agency: "NIS", amountDue: 500, currencyCode: "TTD" },
      { agency: "HEALTH", amountDue: 50, currencyCode: "TTD" },
    ]);
  });

  it("returns zero rows when there are no totals", () => {
    expect(remittanceAgencyAmountsFromTotals([])).toEqual([
      { agency: "PAYE", amountDue: 0, currencyCode: "TTD" },
      { agency: "NIS", amountDue: 0, currencyCode: "TTD" },
      { agency: "HEALTH", amountDue: 0, currencyCode: "TTD" },
    ]);
  });
});

describe("isRemittanceLedgerComplete", () => {
  it("is false when no entries exist", () => {
    expect(isRemittanceLedgerComplete([])).toBe(false);
  });

  it("treats zero-due agencies as satisfied without PAID_FILED", () => {
    expect(
      isRemittanceAgencySatisfied({ status: "DUE", amountDue: 0 }),
    ).toBe(true);
    expect(
      isRemittanceLedgerComplete([
        { status: "PAID_FILED", amountDue: 100 },
        { status: "DUE", amountDue: 0 },
        { status: "PREPARED", amountDue: 0 },
      ]),
    ).toBe(true);
  });

  it("requires PAID_FILED when amount is due", () => {
    expect(
      isRemittanceLedgerComplete([
        { status: "PREPARED", amountDue: 100 },
        { status: "PAID_FILED", amountDue: 50 },
        { status: "PAID_FILED", amountDue: 10 },
      ]),
    ).toBe(false);
  });
});

describe("status transitions", () => {
  it("allows prepared only from DUE", () => {
    expect(canMarkRemittancePrepared("DUE")).toBe(true);
    expect(canMarkRemittancePrepared("PREPARED")).toBe(false);
    expect(canMarkRemittancePrepared("PAID_FILED")).toBe(false);
  });

  it("allows paid/filed from DUE or PREPARED", () => {
    expect(canMarkRemittancePaidFiled("DUE")).toBe(true);
    expect(canMarkRemittancePaidFiled("PREPARED")).toBe(true);
    expect(canMarkRemittancePaidFiled("PAID_FILED")).toBe(false);
    // Paid / filed can be corrected or undone; earlier steps cannot.
    expect(canCorrectRemittancePaidFiled("PAID_FILED")).toBe(true);
    expect(canCorrectRemittancePaidFiled("PREPARED")).toBe(false);
    expect(canCorrectRemittancePaidFiled("DUE")).toBe(false);
  });
});

describe("buildRemittanceLedgerViews", () => {
  it("always returns PAYE, NIS, and HEALTH with TT filing bodies", () => {
    const views = buildRemittanceLedgerViews([
      {
        id: "e1",
        agency: "PAYE",
        status: "PREPARED",
        amountDue: 100,
        currencyCode: "TTD",
        reference: null,
        preparedAt: "2026-08-01T12:00:00.000Z",
        paidFiledAt: null,
        notes: null,
      },
    ]);
    expect(views.map((v) => v.agency)).toEqual(["PAYE", "NIS", "HEALTH"]);
    expect(views[0]?.filingBody).toBe("BIR");
    expect(views[1]?.filingBody).toBe("NIB");
    expect(views[2]?.filingBody).toBe("Health Surcharge");
    expect(views[0]?.status).toBe("PREPARED");
    expect(views[1]?.status).toBe("DUE");
  });
});

describe("remittanceLedgerStatusLabel", () => {
  it("labels TT ledger statuses", () => {
    expect(remittanceLedgerStatusLabel("DUE")).toBe("Due");
    expect(remittanceLedgerStatusLabel("PREPARED")).toBe("Prepared");
    expect(remittanceLedgerStatusLabel("PAID_FILED")).toBe("Paid / filed");
  });
});
