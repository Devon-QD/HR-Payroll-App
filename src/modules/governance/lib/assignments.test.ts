import { describe, expect, it } from "vitest";

import type { MatrixCell, Workspace, WorkspacePerson, WorkspacePosition } from "@/src/modules/governance/data/workspace";
import { assignmentRows, bulkLines, filterAssignments, withBranch } from "./assignments";
import { checkedConditions, conditionText, fieldsUsed } from "./explain";
import { authority, makeOrg, request, stage } from "./fixture";
import { linearGraph } from "./graph";
import { END, START, type WorkflowGraph } from "./model";
import { simulate } from "./plan";

const cell = (over: Partial<MatrixCell>): MatrixCell => ({ status: "FOUND", positionId: null, userId: null, label: "", source: "POSITION_LINE", inherited: true, mandatory: false, ruleId: null, why: "", from: null, to: null, ...over });
const person = (id: string, positionId: string, over: Partial<WorkspacePerson> = {}): WorkspacePerson => ({ id, name: id, number: id, userId: null, canSignIn: true, positionId, departmentId: "d", isActing: false, isBoard: false, status: "ACTIVE", away: false, secondaryPositionIds: [], ownLine: false, ...over });
const seat = (id: string, reportsToPositionId: string | null, holderIds: string[], over: Partial<WorkspacePosition> = {}): WorkspacePosition => ({ id, title: id, code: null, departmentId: "d", reportsToPositionId, isActive: true, isGovernance: false, classificationId: null, managementLevel: null, locationId: null, holderIds, isHead: false, updatedAt: "", ...over });

/** boss over lead, one (ann and bob), empty; cy acts in empty2; dot has her own line, eli a rule, fay two rules. */
const workspace = {
  people: [person("ann", "one"), person("bob", "one"), person("boz", "boss"), person("cy", "lead", { secondaryPositionIds: ["empty2"] }), person("dot", "two", { ownLine: true }), person("eli", "three"), person("fay", "four"), person("gus", "old"), person("hal", "old", { status: "TERMINATED" })],
  positions: [seat("chair", null, [], { isGovernance: true }), seat("boss", "chair", ["boz"]), seat("lead", "boss", ["cy"]), seat("one", "lead", ["ann", "bob"]), seat("empty", null, []), seat("empty2", "boss", ["cy"]), seat("two", "lead", ["dot"], { departmentId: "sub" }), seat("three", "lead", ["eli"]), seat("four", "empty", ["fay"]), seat("old", null, [], { isActive: false })],
  departments: [{ id: "d", name: "Main", parentId: null, managerPositionId: null, minimumOnDuty: null }, { id: "sub", name: "Branch", parentId: "d", managerPositionId: null, minimumOnDuty: null }, { id: "other", name: "Other", parentId: null, managerPositionId: null, minimumOnDuty: null }],
  matrix: {
    dot: { administrative: cell({ source: "PERSON_LINE", positionId: "boss", label: "boz" }) },
    eli: { administrative: cell({ source: "RULE", positionId: "boss", label: "boz", from: "2026-10-01" }) },
    fay: { administrative: cell({ status: "CONFLICT", source: null }) },
  },
  planned: [{ id: "set", title: "Spring", on: "2027-03-01", positionIds: ["one"] }],
  acting: [{ employeeId: "cy", positionId: "empty2", to: "2027-01-31" }],
} as unknown as Workspace;
const rows = assignmentRows(workspace, { positions: { one: "2026-11-02" }, people: { dot: "2026-12-01" }, recordedFrom: "2026-10-15" }, { missing: new Set(["empty"]), emptyAbove: new Set(["four"]) });
const at = (key: string) => rows.find((r) => r.key === key)!;
const all = { query: "", departments: null, bossPositionId: "", show: "all" as const };

describe("assignmentRows", () => {
  it("gives every person in a position a line, and every empty position one", () => {
    expect(rows.map((r) => r.key).sort()).toEqual(["boss:boz", "empty", "empty2:cy", "four:fay", "lead:cy", "one:ann", "one:bob", "three:eli", "two:dot", ":gus"].sort());
    expect(at("one:ann")).toMatchObject({ seat: "OWN", boss: "cy, lead", source: "POSITION", since: "2026-11-02", planned: [{ id: "set", on: "2027-03-01" }], problem: null });
    expect(at("boss:boz")).toMatchObject({ boss: "chair", problem: null });
  });
  it("marks acting, vacant and missing", () => {
    expect(at("empty2:cy")).toMatchObject({ seat: "ACTING", actingUntil: "2027-01-31", boss: "boz, boss" });
    expect(at("lead:cy").seat).toBe("OWN");
    expect(at("empty")).toMatchObject({ seat: "VACANT", name: null, boss: null, problem: "NONE" });
  });
  it("lists someone working without a position in use", () => {
    expect(at(":gus")).toMatchObject({ positionId: null, name: "gus", boss: null, problem: "NO_POSITION" });
  });
  it("shows a person's own line or rule instead of the position's", () => {
    expect(at("two:dot")).toMatchObject({ source: "PERSON", bossPositionId: "boss", since: "2026-12-01" });
    expect(at("three:eli")).toMatchObject({ source: "RULE", since: "2026-10-01" });
    expect(at("four:fay")).toMatchObject({ boss: null, problem: "CONFLICT" });
  });
});

describe("filterAssignments", () => {
  const keys = (f: Partial<Parameters<typeof filterAssignments>[1]>) => filterAssignments(rows, { ...all, ...f }).map((r) => r.key).sort();
  it("finds by person, position and state", () => {
    expect(keys({ query: " ANN " })).toEqual(["one:ann"]);
    expect(keys({ query: "vacant" })).toEqual(["empty"]);
    expect(keys({ show: "problems" })).toEqual([":gus", "empty", "four:fay"]);
    expect(keys({ show: "acting" })).toEqual(["empty2:cy"]);
    expect(keys({ show: "own" })).toEqual(["four:fay", "three:eli", "two:dot"]);
    expect(keys({ show: "planned" })).toEqual(["one:ann", "one:bob"]);
    expect(keys({ bossPositionId: "boss" })).toEqual(["empty2:cy", "lead:cy", "three:eli", "two:dot"]);
  });
  it("takes a department with everything under it", () => {
    expect([...withBranch(workspace.departments, "d")].sort()).toEqual(["d", "sub"]);
    expect(keys({ departments: withBranch(workspace.departments, "sub") })).toEqual(["two:dot"]);
    expect([...withBranch([{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }], "a")].sort()).toEqual(["a", "b"]);
  });
});

describe("bulkLines", () => {
  it("leaves out the manager itself and whoever already reports there", () => {
    expect(bulkLines(workspace.positions, ["lead", "one", "boss", "gone"], "boss")).toEqual({ lines: [{ positionId: "one", from: "lead", reportsToPositionId: "boss" }], already: 1, self: true });
    expect(bulkLines(workspace.positions, ["one", "empty"], null)).toEqual({ lines: [{ positionId: "one", from: "lead", reportsToPositionId: null }], already: 1, self: false });
  });
});

describe("explaining a route", () => {
  const long = { match: "ALL" as const, tests: [{ field: "days", op: "gte" as const, value: 10 }] };
  const paper = { match: "ANY" as const, tests: [{ field: "hasDocument", op: "eq" as const, value: false }, { field: "leaveCategory", op: "in" as const, value: ["SICK", "OTHER"] }] };
  it("puts conditions into words", () => {
    expect(conditionText(long)).toBe("Working days requested is at least 10");
    expect(conditionText(paper)).toBe("Supporting document provided is no or Leave category is one of Sick, Other");
  });
  it("lists only what this request met on its way", () => {
    const graph: WorkflowGraph = {
      version: 1,
      stages: [stage({ key: "first", name: "First" }), stage({ key: "head", name: "Head", mandatory: false }), stage({ key: "after", name: "After head", condition: paper })],
      transitions: [
        { from: START, to: "first", condition: null, otherwise: false },
        { from: "first", to: "head", condition: long, otherwise: false }, { from: "first", to: END, condition: null, otherwise: true },
        { from: "head", to: "after", condition: null, otherwise: false }, { from: "after", to: END, condition: null, otherwise: false },
      ],
    };
    const org = makeOrg((o) => { o.authorities.push(authority({ holderType: "POSITION", holderId: "sup" }), authority({ holderType: "POSITION", holderId: "fin" })); });
    const run = (facts: Record<string, number | boolean>) => checkedConditions(graph, simulate(org, graph, request({ facts })), facts);
    expect(run({ days: 3 })).toEqual([{ about: "From First to Head", text: "Working days requested is at least 10", here: "Working days requested: 3", met: false }]);
    expect(run({ days: 12, hasDocument: true }).map((c) => [c.about, c.met, c.here])).toEqual([["From First to Head", true, "Working days requested: 12"], ["After head", false, "Supporting document provided: yes, Leave category: not known"]]);
    expect(fieldsUsed([graph])).toEqual(["hasDocument", "leaveCategory", "days"]);
  });
  it("says who gets it next when nobody answers, and when nobody can", () => {
    const graph = linearGraph([stage({ key: "a", escalateAfterHours: 48 })]);
    const org = makeOrg((o) => { o.authorities.push(authority({ holderType: "POSITION", holderId: "sup" }), authority({ holderType: "POSITION", holderId: "fin" })); });
    const first = simulate(org, graph, request()).stages[0]!;
    expect(first).toMatchObject({ kind: "ASSIGN", officers: [{ userId: "u-sup" }], onward: { kind: "ASSIGN", officers: [{ userId: "u-fin" }] } });
    expect(simulate(org, linearGraph([stage({ key: "a" })]), request()).stages[0]).not.toHaveProperty("onward");
    expect(simulate(org, linearGraph([stage({ key: "a", escalateAfterHours: 48, fallback: ["PRIMARY"] })]), request()).stages[0]!.onward!.kind).toBe("HOLD");
  });
});
