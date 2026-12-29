import { describe, expect, it } from "vitest";

import type { Levels } from "@/src/modules/inventory/lib/levels";
import { stockAlertOf } from "@/src/modules/inventory/lib/stock-alerts";

const levels = (over: Partial<Levels> = {}): Levels => ({ earlyWarnAt: 5, reorderAt: 3, criticalAt: 1, minLevel: null, maxLevel: 12, reorderQuantity: null, alertsOn: true, ...over });
const unit = { name: "Each", plural: "Each" };
const row = (stock: "out" | "critical" | "reorder" | "early" | "ok", available: number, extra: Partial<Parameters<typeof stockAlertOf>[0]> = {}) => ({
  name: "HP 230A toner",
  available,
  stock,
  levels: levels(),
  suggested: 12 - available,
  unit,
  ...extra,
});

describe("stockAlertOf", () => {
  it("does not alert for stock that is only low for how fast it is used", () => {
    expect(stockAlertOf(row("reorder", 3, { levels: null, lowByUse: true }))).toBeNull();
    expect(stockAlertOf(row("reorder", 3, { onTheWay: true }))).toBeNull();
    // A reorder point typed for one store still alerts.
    expect(stockAlertOf(row("reorder", 3, { levels: null }))).not.toBeNull();
  });

  it("alerts at the reorder point, critical level and zero, with what to order", () => {
    expect(stockAlertOf(row("reorder", 3))).toEqual({ level: "reorder", title: "Time to reorder: HP 230A toner", message: "3 each available · reorder at 3 · order about 9 each." });
    expect(stockAlertOf(row("critical", 1))?.title).toBe("Critically low: HP 230A toner");
    expect(stockAlertOf(row("out", 0))?.message).toBe("None available · reorder at 3 · order about 12 each.");
  });
  it("stays quiet for the early warning and healthy stock", () => {
    expect(stockAlertOf(row("early", 5))).toBeNull();
    expect(stockAlertOf(row("ok", 9))).toBeNull();
  });
  it("stays quiet when the item's alerts are switched off", () => {
    expect(stockAlertOf(row("out", 0, { levels: levels({ alertsOn: false }) }))).toBeNull();
  });
});
