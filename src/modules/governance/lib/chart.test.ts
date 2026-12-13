import { describe, expect, it } from "vitest";

import { fitCamera, layoutChart, openingCamera, type ChartNode } from "./chart";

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

describe("openingCamera", () => {
  const box = { w: 900, h: 600 };
  // A board of eight under the chair, with the manager and all the staff at one side.
  const wide = [node("chair", null), ...Array.from({ length: 8 }, (_, i) => node(`b${i}`, "chair")), node("gm", "chair"), ...Array.from({ length: 12 }, (_, i) => node(`s${i}`, "gm"))];
  it("shows all of a small chart", () => {
    const l = layoutChart([node("a", null), node("b", "a")], options);
    expect(openingCamera(l, box, options)).toEqual(fitCamera(l, box));
  });
  it.each([false, true])("opens a wide chart readable, on the person most people sit under (sideways: %s)", (horizontal) => {
    const o = { ...options, horizontal, nodeWidth: 224, nodeHeight: 68 };
    const l = layoutChart(wide, o);
    expect(fitCamera(l, box).k).toBeLessThan(0.8);
    const c = openingCamera(l, box, o);
    expect(c.k).toBe(0.8);
    const gm = l.nodes.find((n) => n.id === "gm")!;
    const x = gm.x * c.k + c.x, y = gm.y * c.k + c.y;
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + 224 * c.k).toBeLessThanOrEqual(box.w);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + 68 * c.k).toBeLessThanOrEqual(box.h);
    // Clear of the toolbar.
    const under = openingCamera(l, { ...box, top: 160 }, o);
    expect(gm.y * under.k + under.y).toBeGreaterThanOrEqual(160);
    expect((gm.y + 68) * under.k + under.y).toBeLessThanOrEqual(box.h);
  });
});
