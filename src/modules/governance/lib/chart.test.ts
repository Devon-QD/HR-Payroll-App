import { describe, expect, it } from "vitest";

import { layoutChart, type ChartNode } from "./chart";

const node = (id: string, parentId: string | null): ChartNode => ({ id, parentId, title: id, subtitle: "", tags: [], employeeId: null, positionId: null, departmentId: null });
const options = { collapsed: new Set<string>(), horizontal: false, nodeWidth: 100, nodeHeight: 40, gapX: 10, gapY: 30 };

describe("layoutChart", () => {
  it("centres a manager over their people and never overlaps cards", () => {
    const l = layoutChart([node("a", null), node("b", "a"), node("c", "a"), node("d", "b"), node("e", "b")], options);
    const at = (id: string) => l.nodes.find((n) => n.id === id)!;
    expect(at("b").x).toBe((at("d").x + at("e").x) / 2);
    expect(l.links).toHaveLength(4);
    for (const n of l.nodes) for (const m of l.nodes) if (n !== m && n.y === m.y) expect(Math.abs(n.x - m.x)).toBeGreaterThanOrEqual(110);
  });
  it("hides the people under a collapsed card and counts them", () => {
    const l = layoutChart([node("a", null), node("b", "a"), node("c", "b")], { ...options, collapsed: new Set(["b"]) });
    expect(l.nodes.map((n) => n.id).sort()).toEqual(["a", "b"]);
    expect(l.nodes.find((n) => n.id === "b")).toMatchObject({ children: 1, collapsed: true });
  });
  it("still draws everyone when the data has a circle or a missing manager", () => {
    const l = layoutChart([node("a", "c"), node("b", "a"), node("c", "b"), node("d", "gone")], options);
    expect(l.nodes).toHaveLength(4);
  });
  it("lays out 600 people quickly", () => {
    const many = Array.from({ length: 600 }, (_, i) => node(`n${i}`, i === 0 ? null : `n${Math.floor((i - 1) / 5)}`));
    const start = performance.now();
    expect(layoutChart(many, options).nodes).toHaveLength(600);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
