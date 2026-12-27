import { describe, expect, it } from "vitest";

import type { MatrixCell, Workspace, WorkspacePerson, WorkspacePosition } from "@/src/modules/governance/data/workspace";
import { buildChart, chartViews, fitCamera, layoutChart, openingCamera, type ChartNode } from "./chart";
import { forOrganisationPage } from "./organisation-page";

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

/** Chair (Board) over the General Manager, over two leads who share a title, with a person under each and one empty seat. */
function organisation(): Workspace {
  const person = (id: string, positionId: string, more: Partial<WorkspacePerson> = {}): WorkspacePerson => ({ id, name: id, number: id, userId: `u-${id}`, canSignIn: true, positionId, departmentId: "d", isActing: false, isBoard: false, status: "ACTIVE", away: false, secondaryPositionIds: [], ownLine: false, ...more });
  const seat = (id: string, reportsToPositionId: string | null, holderIds: string[], isGovernance = false): WorkspacePosition => ({ id, title: id, code: null, departmentId: "d", reportsToPositionId, isActive: true, isGovernance, classificationId: null, managementLevel: null, locationId: null, holderIds, isHead: false, updatedAt: "" });
  const cell = (positionId: string | null): MatrixCell => ({ status: positionId ? "FOUND" : "NONE", positionId, userId: null, label: "", source: null, inherited: true, mandatory: false, ruleId: null, why: "", from: null, to: null });
  const line = { gm: "chair", ava: "gm", cal: "gm", ben: "lead-a", dee: "lead-b", eve: "spare" } as Record<string, string>;
  return {
    asOf: "2026-12-13", planned: [], acting: [], linesSince: null, approveReportingChanges: false, moreContexts: [],
    people: [person("chairperson", "chair", { isBoard: true }), person("gm", "gm"), person("ava", "lead-a"), person("cal", "lead-b"), person("ben", "one"), person("dee", "two", { canSignIn: false }), person("eve", "three")],
    positions: [seat("chair", null, ["chairperson"], true), seat("gm", "chair", ["gm"]), seat("lead-a", "gm", ["ava"]), seat("lead-b", "gm", ["cal"]), seat("one", "lead-a", ["ben"]), seat("two", "lead-b", ["dee"]), seat("spare", "lead-a", []), seat("three", "spare", ["eve"])],
    departments: [{ id: "d", name: "d", parentId: null, managerPositionId: "gm", minimumOnDuty: null }], locations: [], classifications: [],
    contexts: [{ code: "administrative", name: "Administrative", parentCode: null }, { code: "leave", name: "All leave", parentCode: null }],
    customTypes: [],
    matrix: Object.fromEntries(Object.entries(line).map(([id, to]) => [id, { administrative: cell(to), leave: cell(to) }])),
    coverages: [{ id: "c", kind: "DELEGATION", reference: null, fromUserId: "u-gm", toUserId: "u-ava", from: "2026-12-01", to: null, live: true }],
    groups: [{ id: "g", name: "g", isActive: true, members: [] }], users: [{ id: "u-gm", name: "gm", employeeId: "gm" }],
    problems: [{ kind: "RULES", text: "Two rules", href: null }, { kind: "CIRCLE", text: "A circle", href: null }],
  };
}

describe("the Organisation page", () => {
  it("puts each person under who they report to, leaves the Board out and shows only empty seats as vacant", () => {
    const { nodes } = buildChart(forOrganisationPage(organisation(), true), "people");
    const under = Object.fromEntries(nodes.map((n) => [n.id, n.parentId]));
    expect(under).toEqual({ "e:gm": null, "e:ava": "e:gm", "e:cal": "e:gm", "e:ben": "e:ava", "e:dee": "e:cal", "e:eve": "p:spare", "p:spare": "e:ava" });
    expect(nodes.filter((n) => n.tags.includes("vacant")).map((n) => n.id)).toEqual(["p:spare"]);
  });
  it("never names a Board member, and does not call their seat vacant", () => {
    const chair = buildChart(forOrganisationPage(organisation(), true), "positions").nodes.find((n) => n.id === "p:chair")!;
    expect(chair).toMatchObject({ subtitle: "Board seat", tags: ["board"] });
  });
  it("gives a directory viewer the structure and nothing about signing", () => {
    const w = forOrganisationPage(organisation(), false);
    expect(w).toMatchObject({ coverages: [], groups: [], users: [], contexts: [{ code: "administrative" }], problems: [{ kind: "CIRCLE" }] });
    expect(w.people.every((p) => p.userId === null && p.canSignIn)).toBe(true);
    expect(Object.values(w.matrix).every((cells) => Object.keys(cells).join() === "administrative")).toBe(true);
    expect(chartViews(w.contexts, false).map((v) => v.id)).toEqual(["people", "positions", "departments"]);
    // The same people in the same places as someone with full access sees.
    const places = (x: Workspace) => buildChart(x, "people").nodes.map((n) => [n.id, n.parentId]);
    expect(places(w)).toEqual(places(forOrganisationPage(organisation(), true)));
  });
});
