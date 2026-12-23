import { describe, expect, it } from "vitest";

import {
  resourceHeadlineFigures,
  resourceHeadlines,
  resourceKeyFigures,
  utilisation,
  type AssetFacts,
  type ResourceFacts,
  type StockFacts,
} from "@/src/modules/reports/lib/resource-insights-story";

const months = ["2026-10", "2026-11", "2026-12"];

function assets(overrides: Partial<AssetFacts> = {}): AssetFacts {
  return {
    now: { inService: 40, assigned: 30, available: 8, inRepair: 2, awaitingCheck: 0, warrantyEndingSoon: 3, maintenanceDue: 1, maintenanceOverdue: 0 },
    addedByMonth: [1, 2, 3],
    purchaseCostByMonth: [1000, 0, 2000],
    maintenanceCostByMonth: [0, 500, 500],
    maintenanceJobsByMonth: [0, 1, 1],
    byCategory: [],
    byDepartment: [],
    byStatus: [],
    topCost: [],
    ...overrides,
  };
}

function stock(overrides: Partial<StockFacts> = {}): StockFacts {
  return {
    now: { items: 20, needRestock: 2, out: 0 },
    issuesByMonth: [3, 4, 5],
    issuedValueByMonth: [100, 200, 300],
    receivedValueByMonth: [500, 0, 0],
    requestsByMonth: [1, 0, 2],
    topItems: [{ label: "Toner 26A", value: 400 }],
    byRecipient: [],
    byDepartment: [],
    byEquipmentType: [],
    byBrand: [],
    ...overrides,
  };
}

const facts = (a: AssetFacts | null, s: StockFacts | null): ResourceFacts => ({ months, assets: a, stock: s });

describe("resourceKeyFigures", () => {
  it("compares period figures with a year earlier and marks today-only figures", () => {
    const figures = resourceKeyFigures(facts(assets(), stock()), facts(assets({ purchaseCostByMonth: [0, 0, 1000], maintenanceCostByMonth: [0, 0, 0] }), stock()));
    const byId = new Map(figures.map((f) => [f.id, f]));
    expect(byId.get("asset-spend")).toMatchObject({ value: 4000, previous: 1000, format: "money" });
    expect(byId.get("assets-in-service")).toMatchObject({ value: 40, previous: null, today: true });
    expect(byId.get("assets-in-use")!.value).toBe(75);
    expect(byId.get("stock-issued-value")).toMatchObject({ value: 600, previous: 600 });
    expect(byId.get("asset-spend")!.today).toBeUndefined();
  });

  it("leaves out stock values without cost access, and sections the viewer can't see", () => {
    const figures = resourceKeyFigures(facts(null, stock({ issuedValueByMonth: null, receivedValueByMonth: null })), null);
    const ids = figures.map((f) => f.id);
    expect(ids).not.toContain("stock-issued-value");
    expect(ids).not.toContain("asset-spend");
    expect(ids).toContain("stock-issues");
    expect(resourceHeadlineFigures(figures).map((f) => f.id)).toEqual(["stock-issues", "stock-restock", "stock-requests"]);
  });
});

describe("utilisation", () => {
  it("is null with nothing in service", () => {
    expect(utilisation(assets({ now: { ...assets().now, inService: 0, assigned: 0 } }))).toBeNull();
    expect(utilisation(null)).toBeNull();
  });
});

describe("resourceHeadlines", () => {
  it("says at most three things, keeping an out-of-stock warning", () => {
    const lines = resourceHeadlines(facts(assets(), stock({ now: { items: 20, needRestock: 3, out: 1 } })), facts(assets(), stock()));
    expect(lines).toHaveLength(3);
    expect(lines[lines.length - 1]).toMatchObject({ tone: "bad" });
    expect(lines.map((l) => l.text).join(" ")).toContain("1 already out");
  });

  it("names the top item and how stock moved", () => {
    const lines = resourceHeadlines(facts(null, stock()), facts(null, stock({ issuedValueByMonth: [100, 100, 100] })));
    expect(lines[0]!.text).toBe("$600 of stock was given out, 100% more than a year earlier; Toner 26A the most.");
  });
});
