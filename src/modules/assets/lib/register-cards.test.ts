import { describe, expect, it } from "vitest";

import type { CountRow } from "./count-due";
import { managersText, registerNote, type CardSupply } from "./register-cards";

const item = (name: string, stock: string, over: Partial<CardSupply> = {}): CardSupply => ({ id: name, name, stock, onTheWay: false, left: "1 toner", suggested: 4, ...over });
const due = (kind: CountRow["kind"], dueOn: string): CountRow => ({ kind, every: 1, total: 9, done: 2, due: true, dueOn });

describe("registerNote", () => {
  it("puts what runs out before a count, worst first", () => {
    expect(registerNote("r", [item("Ink", "ok"), item("Cyan", "reorder"), item("Black", "out")], [due("selfServe", "2026-12-01")])).toMatchObject({ title: "Black and 1 more", detail: "None left", href: "/assets?register=r&part=supplies" });
    expect(registerNote("r", [item("Cyan", "reorder")], [])).toMatchObject({ title: "Cyan", detail: "1 toner left", href: "/assets/inventory?item=Cyan" });
  });
  it("leaves out what is on its way, then says what is late to be counted", () => {
    expect(registerNote("r", [item("Cyan", "reorder", { onTheWay: true })], [due("equipment", "2026-12-20"), due("selfServe", "2026-12-01")])).toMatchObject({ title: "Quick count is due", href: "/assets/inventory/stocktakes/quick?register=r" });
    expect(registerNote("r", [], [due("equipment", "2026-12-20")])).toMatchObject({ detail: "2 of 9 seen", action: "Check" });
    expect(registerNote("r", [], [])).toBeNull();
  });
});

it("names who manages it in a few words", () => {
  expect([[], ["A"], ["A", "B"], ["A", "B", "C"]].map(managersText)).toEqual(["Nobody chosen to manage it", "Managed by A", "Managed by A and B", "Managed by A and 2 more"]);
});
