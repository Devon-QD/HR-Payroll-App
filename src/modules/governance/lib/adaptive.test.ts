/** One policy for everyone: the route follows where the employee stands. */
import { describe, expect, it } from "vitest";

import { peopleBetween, resolveStage, toTell } from "./authority";
import { away, makeOrg, request, stage } from "./fixture";
import { linearGraph, validateGraph } from "./graph";
import type { OrgSnapshot, Stage } from "./model";
import { approversOf, simulate } from "./plan";

const gm = { kind: "POSITION", positionId: "gm" } as const;
const policy = linearGraph([stage({ key: "ack", action: "ACKNOWLEDGE", alsoTell: [{ kind: "BETWEEN" }] }), stage({ key: "ok", selector: gm })]);
const route = (org: OrgSnapshot, who: string, graph = policy) => simulate(org, graph, request({ subjectEmployeeId: `e-${who}`, initiatorUserId: `u-${who}` })).stages.map((s) => (s.kind === "ASSIGN" ? `${s.stage.action}:${s.officers[0]!.userId}` : s.kind));

describe("one policy, wherever someone stands", () => {
  it("asks the supervisor to acknowledge and the General Manager to approve", () => {
    expect(route(makeOrg(), "ao1")).toEqual(["ACKNOWLEDGE:u-sup", "APPROVE:u-gm"]);
    expect(route(makeOrg(), "ao2")).toEqual(["ACKNOWLEDGE:u-fin", "APPROVE:u-gm"]);
  });
  it("asks the General Manager once when they are also the supervisor", () => {
    const s = simulate(makeOrg(), policy, request({ subjectEmployeeId: "e-fin" }));
    expect(s.stages.map((x) => x.kind)).toEqual(["PASS_OVER", "ASSIGN"]);
    expect(s).toMatchObject({ held: false, outcome: "APPROVED" });
  });
  it("asks once when the supervisor is away and the approver is next up", () => {
    expect(route(makeOrg((o) => o.absences.push(away("sup"), away("fin"))), "ao1")).toEqual(["PASS_OVER", "APPROVE:u-gm"]);
  });
  it("still asks twice where the stage has work of its own, or the organisation says so", () => {
    const withNote = linearGraph([stage({ key: "ack", action: "ACKNOWLEDGE", needsNote: true }), stage({ key: "ok", selector: gm })]);
    expect(route(makeOrg(), "fin", withNote)).toHaveLength(2);
    expect(route(makeOrg(), "fin", withNote)[0]).toBe("ACKNOWLEDGE:u-gm");
    expect(route(makeOrg((o) => { o.policy.duplicateOfficer = "SEPARATE"; }), "fin")[0]).toBe("ACKNOWLEDGE:u-gm");
  });
  it("does not count an approval this request never comes to", () => {
    const small = linearGraph([stage({ key: "ack", action: "ACKNOWLEDGE" }), stage({ key: "ok", selector: gm, condition: { match: "ALL", tests: [{ field: "days", op: "gt", value: 10 }] } })]);
    const s = simulate(makeOrg(), small, request({ subjectEmployeeId: "e-fin", facts: { days: 5 } }));
    expect(s.stages.map((x) => x.kind)).toEqual(["ASSIGN"]);
  });
  it("follows a person to a new supervisor", () => {
    expect(route(makeOrg((o) => { o.employees.get("e-ao1")!.reportsToPositionId = "adm"; }), "ao1")[0]).toBe("ACKNOWLEDGE:u-adm");
  });
});

describe("people in between", () => {
  const between = (who: string, org = makeOrg()) => { const r = request({ subjectEmployeeId: `e-${who}` }); return peopleBetween(org, r, approversOf(org, policy, r)); };
  it("are above the supervisor and below the approver", () => {
    expect(between("ao1")).toEqual(["u-fin"]);
    expect(between("ao2")).toEqual([]);
    expect(between("fin")).toEqual([]);
  });
  it("are nobody when the approver is not on the line, or the line is a circle", () => {
    const org = makeOrg(), r = request();
    expect(peopleBetween(org, r, new Set(["u-ext"]))).toEqual([]);
    expect(between("ao1", makeOrg((o) => { o.positions.get("fin")!.reportsToPositionId = "sup"; }))).toEqual([]);
  });
  it("are told, and can never be asked to act", () => {
    const org = makeOrg(), r = request();
    expect(toTell(org, [{ kind: "BETWEEN" }], r, approversOf(org, policy, r)).userIds).toEqual(["u-fin"]);
    expect(validateGraph(linearGraph([stage({ key: "a", selector: { kind: "BETWEEN" } })])).some((i) => i.level === "error")).toBe(true);
  });
});

describe("a gap in the organisation", () => {
  const head: Stage = stage({ key: "a", selector: { kind: "DEPARTMENT_HEAD" } });
  const headless = (change: (o: OrgSnapshot) => void = () => {}) => makeOrg((o) => { for (const d of o.departments.values()) d.managerPositionId = null; change(o); });
  it("sends it to the person they report to when the department has no head", () => {
    const r = resolveStage(headless(), head, request());
    expect(r).toMatchObject({ status: "RESOLVED", officers: [{ userId: "u-sup" }] });
    expect(r.trace[0]!.note).toContain("no head");
  });
  it("says what is missing when nobody can act", () => {
    const r = resolveStage(headless((o) => { o.positions.get("ao1")!.reportsToPositionId = null; }), head, request());
    expect(r).toMatchObject({ status: "HELD", reason: expect.stringContaining("no head") });
    expect((r as { reason: string }).reason).toContain("no reporting line");
  });
});
