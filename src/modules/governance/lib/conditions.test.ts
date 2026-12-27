import { describe, expect, it } from "vitest";

import { checkActor, resolveStage, type ActorTask } from "./authority";
import { fieldsFor, leaveKinds, leaveRequestType, leaveTypeCode, leaveTypeContexts, leaveTypeIdOf } from "./contexts";
import { conditionText } from "./explain";
import { makeOrg, request, rule, stage, TODAY } from "./fixture";
import { advance, conditionPasses, initialState, linearGraph, reopen, testProblem, validateGraph } from "./graph";
import type { Condition, ConditionTest, WorkflowGraph } from "./model";
import { resolveRelationship, resolveRule, subjectScope } from "./rules";

const test = (field: string, op: ConditionTest["op"], value: ConditionTest["value"], months?: number): ConditionTest => ({ field, op, value, ...(months ? { months } : {}) });
const all = (...tests: ConditionTest[]): Condition => ({ match: "ALL", tests });
const errors = (g: WorkflowGraph) => validateGraph(g).filter((i) => i.level === "error").map((i) => i.message);

describe("conditions", () => {
  it("compares with between, is one of and is not one of", () => {
    const between = all(test("days", "between", [3, 10]));
    expect([2, 3, 7, 10, 11].map((days) => conditionPasses(between, { days }))).toEqual([false, true, true, true, false]);
    expect(conditionPasses(between, {})).toBe(false);
    expect(conditionPasses(all(test("department", "in", ["a", "b"])), { department: "b" })).toBe(true);
    expect(conditionPasses(all(test("department", "notIn", ["a", "b"])), { department: "b" })).toBe(false);
    expect(conditionPasses(all(test("department", "notIn", ["a", "b"])), { department: "c" })).toBe(true);
  });

  it("judges brackets on their own", () => {
    // Paid, and (long or thin cover)
    const c: Condition = { match: "ALL", tests: [test("isPaid", "eq", true)], groups: [{ match: "ANY", tests: [test("days", "gt", 10), test("belowMinimumStaffing", "eq", true)] }] };
    expect(conditionPasses(c, { isPaid: true, days: 2, belowMinimumStaffing: true })).toBe(true);
    expect(conditionPasses(c, { isPaid: true, days: 12, belowMinimumStaffing: false })).toBe(true);
    expect(conditionPasses(c, { isPaid: true, days: 2, belowMinimumStaffing: false })).toBe(false);
    expect(conditionPasses(c, { isPaid: false, days: 12, belowMinimumStaffing: true })).toBe(false);
    expect(conditionText(c)).toContain("(");
    // Empty brackets never decide anything.
    expect(conditionPasses({ match: "ANY", tests: [test("days", "gt", 5)], groups: [{ match: "ALL", tests: [] }] }, { days: 1 })).toBe(false);
  });

  it("keeps a counted fact apart for each period", () => {
    const facts = { takenDays: 4, "takenDays:12": 15 };
    expect(conditionPasses(all(test("takenDays", "gt", 10)), facts)).toBe(false);
    expect(conditionPasses(all(test("takenDays", "gt", 10, 12)), facts)).toBe(true);
  });

  it("will not publish an unfinished condition, and invents no figure for it", () => {
    expect(testProblem(test("days", "gt", null))).toBe("give a number");
    expect(testProblem(test("days", "between", [5, 2]))).toBe("put the lower number first");
    expect(testProblem(test("department", "in", []))).toBe("choose at least one");
    expect(testProblem(test("isPaid", "eq", false))).toBeNull();
    expect(errors(linearGraph([stage({ key: "a", condition: all(test("days", "gt", null)) })]))[0]).toContain("give a number");
    const inBrackets: Condition = { match: "ALL", tests: [test("days", "gt", 1)], groups: [all(test("amount", "lt", null))] };
    expect(errors(linearGraph([stage({ key: "a", condition: inBrackets })]))).toHaveLength(1);
  });
});

describe("the employee's own stages", () => {
  const own = stage({ key: "a", action: "SELF_ASSESS", selector: { kind: "SUBJECT" } });

  it("go to the employee, who can never approve their own request", () => {
    const org = makeOrg();
    const result = resolveStage(org, own, request());
    expect(result).toMatchObject({ status: "RESOLVED", officers: [{ userId: "u-ao1", capacity: "EMPLOYEE" }] });
    expect(errors(linearGraph([own]))).toEqual([]);
    for (const action of ["APPROVE", "CERTIFY", "RECOMMEND", "MODERATE", "EVALUATE"] as const) expect(errors(linearGraph([stage({ key: "a", action, selector: { kind: "SUBJECT" } })]))).toHaveLength(1);
    expect(errors(linearGraph([stage({ key: "a", action: "RESPOND" })]))[0]).toContain("only the employee");
  });

  it("are refused to anyone else", () => {
    const org = makeOrg();
    const task = { capacity: "EMPLOYEE", assigneeUserId: "u-ao1", capabilityCode: null, delegationId: null, onBehalfOfUserId: null, authorityReference: null } as ActorTask;
    const asked = (userId: string, t = task, action: "SELF_ASSESS" | "APPROVE" = "SELF_ASSESS") => checkActor(org, userId, [], t, { action, request: request() });
    expect(asked("u-ao1")).toMatchObject({ ok: true });
    expect(asked("u-sup")).toMatchObject({ ok: false });
    // An approval stays closed to them, however it reached them.
    expect(asked("u-ao1", task, "APPROVE")).toMatchObject({ ok: false });
    expect(asked("u-ao1", { ...task, capacity: "PRIMARY" }, "APPROVE")).toMatchObject({ ok: false });
  });
});

describe("going back", () => {
  const graph = linearGraph([stage({ key: "a" }), stage({ key: "b" }), stage({ key: "c", sendBackTo: ["a"] })]);

  it("opens the earlier stage and everything after it again, once more from the start", () => {
    let state = advance(graph, initialState(graph), null, {}).state;
    for (const key of ["a", "b"]) state = advance(graph, state, [{ key, status: "DONE" }], {}).state;
    expect(state.stages).toEqual({ a: "DONE", b: "DONE", c: "ACTIVE" });
    const back = reopen(graph, state, "a", { a: 1, b: 1, c: 1 });
    expect(back.state.stages).toEqual({ a: "ACTIVE", b: "WAITING", c: "WAITING" });
    expect(back.state.since).toEqual({ a: 1, b: 1, c: 1 });
    expect(back.state.ended).toBe(false);
    // The usual rule carries it on from there.
    expect(advance(graph, back.state, [{ key: "a", status: "DONE" }], {}).state.stages.b).toBe("ACTIVE");
  });

  it("only goes to an earlier stage somebody acts on", () => {
    expect(errors(graph)).toEqual([]);
    expect(errors(linearGraph([stage({ key: "a", sendBackTo: ["b"] }), stage({ key: "b" })]))).toHaveLength(1);
    expect(errors(linearGraph([stage({ key: "a", action: "NOTIFY" }), stage({ key: "b", sendBackTo: ["a"] })]))).toHaveLength(1);
    expect(errors(linearGraph([stage({ key: "a", sendBackTo: ["gone"] })]))).toHaveLength(1);
  });
});

describe("a route for each leave type", () => {
  const types = leaveTypeContexts([{ id: "mat", name: "Maternity leave", category: "OTHER", isActive: true }, { id: "vac", name: "Vacation leave", category: "VACATION", isActive: true }, { id: "old", name: "Old leave", category: null, isActive: false }]);
  const withTypes = () => makeOrg((o) => { for (const c of types) o.contexts.set(c.code, c); });

  it("follows its category until it has a rule of its own", () => {
    const org = withTypes();
    org.rules.push(rule({ kind: "WORKFLOW", contextCode: "leave.other", scopeType: "ORGANIZATION", templateId: "usual" }), rule({ kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", templateId: "all" }));
    org.contexts.set("leave.other", { code: "leave.other", name: "Other leave", parentCode: "leave" });
    const chosen = (code: string) => { const r = resolveRule(org, { kind: "WORKFLOW", contextCode: code, scope: subjectScope(org, "e-ao1"), at: TODAY }); return r.status === "FOUND" ? r.match.rule.templateId : r.status; };
    expect([chosen(leaveTypeCode("mat")), chosen(leaveTypeCode("vac"))]).toEqual(["usual", "all"]);
    org.rules.push(rule({ kind: "WORKFLOW", contextCode: leaveTypeCode("mat"), scopeType: "ORGANIZATION", templateId: "maternity" }));
    expect([chosen(leaveTypeCode("mat")), chosen("leave.other")]).toEqual(["maternity", "usual"]);
    // Officers follow the same way.
    expect(resolveRelationship(org, { employeeId: "e-ao1", contextCode: leaveTypeCode("mat"), at: TODAY })).toMatchObject({ positionId: "sup", inherited: true });
  });

  it("names each type, and lists only those that can differ", () => {
    const org = withTypes();
    expect(leaveRequestType("SICK")).toBe("leave.sick");
    expect(leaveTypeIdOf(leaveRequestType("SICK", "x"))).toBe("x");
    expect(types.map((t) => t.name)).toEqual(["Maternity leave", "Vacation leave (this type only)", "Old leave"]);
    expect(leaveKinds(org)).toHaveLength(4);
    expect(leaveKinds(org, true)).toEqual([...leaveKinds(org), leaveTypeCode("mat"), leaveTypeCode("vac")]);
    expect(fieldsFor(org).find((f) => f.field === "leaveType")?.options?.map((o) => o.label)).toContain("Old leave (not in use)");
  });
});
