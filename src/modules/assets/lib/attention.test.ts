import { describe, expect, it } from "vitest";

import { attentionCount, attentionList, attentionViewFor, type AttentionFacts } from "./attention";
import type { AssetFigures } from "./resource-overview";

const facts = (over: Partial<AttentionFacts> = {}): AttentionFacts => ({
  today: "2026-12-29", reorder: [], requisitionTypeId: "t1", requests: [], repairsLate: [], service: [], orders: [], counts: [], entries: 0, figures: null, may: { repair: true, receive: true }, ...over,
});
const supply = (id: string, stock: "out" | "critical" | "reorder", suggested: number | null = 10) => ({ id, name: id, available: stock === "out" ? 0 : 2, stock, suggested, unit: { name: "Pack", plural: "Packs" }, levels: { reorderAt: 5 } });
const figures: AssetFigures = { total: 8, available: 1, inRepair: 2, leaving: 0, warrantyEnded: 3, oldestWarrantyEnd: "2025-12-01", warrantyEnding: 0, overdueLoans: 1, neverCounted: 4 };

describe("what needs attention", () => {
  it("puts what is late or stopping someone first, and leaves what can wait out of the count", () => {
    const items = attentionList(
      facts({
        reorder: [supply("ink", "reorder"), supply("paper", "out")],
        requests: [{ id: "decide-1", name: "Morgan Chen", items: "2 pens", asked: "today", step: "decide" }],
        repairsLate: [{ id: "r1", assetId: "a1", title: "AST-1: Screen", detail: "at Repairs Ltd since 18 Dec", late: "3 days overdue" }],
        figures,
      }),
    );
    expect(items.map((item) => [item.tone, item.id])).toEqual([
      ["now", "decide-1"], ["now", "repair-r1"], ["now", "supply-paper"], ["now", "loans"],
      ["soon", "supply-ink"], ["soon", "warranty"],
      ["later", "counted"],
    ]);
    expect(attentionCount(items)).toBe(6);
  });

  it("gives each row the one button that deals with it", () => {
    const [request, repair, low] = attentionList(
      facts({ requests: [{ id: "give-1", name: "Rowan Cruz", items: "1 ream", asked: "today", step: "give out" }], repairsLate: [{ id: "r1", assetId: "a1", title: "x", detail: "y", late: "Late" }], reorder: [supply("ink", "critical", 4)] }),
    );
    expect(request!.action).toEqual({ label: "Give out", decide: "give-1", name: "Rowan Cruz" });
    expect(repair!.action).toEqual({ label: "Back from repair", href: "/assets?asset=a1" });
    expect(low!.action).toMatchObject({ label: "Reorder 4", href: "/registry/new?type=t1&reorder=ink" });
  });

  it("offers only what the person may do", () => {
    const items = attentionList(
      facts({ requisitionTypeId: null, may: { repair: false, receive: false }, reorder: [supply("ink", "out")], service: [{ id: "s1", assetId: "a1", title: "Oil", detail: "", overdue: true }], orders: [{ id: "o1", reference: "R1", name: "Toner", supplier: null, neededBy: "2026-12-20" }] }),
    );
    expect(items.map((item) => (item.action && "href" in item.action ? item.action.label : null))).toEqual([null, "See it", "See it"]);
  });

  it("lists an order once it is due within a week, not before", () => {
    const order = (id: string, neededBy: string | null) => ({ id, reference: id, name: "Toner", supplier: null, neededBy });
    const items = attentionList(facts({ orders: [order("late", "2026-12-28"), order("near", "2027-01-05"), order("far", "2027-01-06"), order("open", null)] }));
    expect(items.map((item) => [item.id, item.tone])).toEqual([["order-late", "now"], ["order-near", "soon"]]);
    expect(items[0]!.detail).toContain("needed 1 day ago");
  });

  it("opens the tab asked for, or the first this person has", () => {
    const has = { all: false, requests: true, orders: false, entries: true };
    expect(attentionViewFor("entries", has)).toBe("entries");
    expect(attentionViewFor("orders", has)).toBe("requests");
    expect(attentionViewFor(undefined, { ...has, all: true })).toBe("all");
    expect(attentionViewFor("all", { all: false, requests: false, orders: false, entries: false })).toBeNull();
  });
});
