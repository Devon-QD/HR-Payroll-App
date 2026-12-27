import { describe, expect, it } from "vitest";

import { checkActor, resolveStage, wouldCreateCoverageLoop, type ActorTask } from "./authority";
import { assessCoverage } from "./coverage";
import { authority, away, cover, d, makeOrg, request, rule, stage, TODAY } from "./fixture";
import { advance, finalOutcome, initialState, linearGraph, validateGraph } from "./graph";
import type { OrgSnapshot, WorkflowGraph } from "./model";
import { findRuleConflicts, resolveRelationship, resolveRule, subjectScope, wouldCreateReportingLoop } from "./rules";

const who = (org: OrgSnapshot, s = stage({ key: "a" }), r = request(), ex?: Set<string>) => {
  const result = resolveStage(org, s, r, ex);
  return result.status === "RESOLVED" ? result.officers.map((o) => `${o.userId}:${o.capacity}`).join(",") : result.status;
};
const officer = (org: OrgSnapshot, code: string, employee = "ao1") => {
  const r = resolveRelationship(org, { employeeId: `e-${employee}`, contextCode: code, at: TODAY });
  return r.status === "FOUND" ? (r.positionId ?? r.userId) : r.status;
};

describe("relationships and precedence", () => {
  it("gives two people with the same title different officers", () => {
    expect(officer(makeOrg(), "leave.vacation", "ao1")).toBe("sup");
    expect(officer(makeOrg(), "leave.vacation", "ao2")).toBe("fin");
  });
  it("separates sick leave from vacation", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "leave.sick", scopeType: "ORGANIZATION", targetPositionId: "adm" })));
    expect(officer(org, "leave.sick")).toBe("adm");
    expect(officer(org, "leave.vacation")).toBe("sup");
  });
  it("prefers the person, then position, employment profile, classification, nearest department, location, organisation", () => {
    const order = [["ORGANIZATION", null, "gm"], ["LOCATION", "tt", "adm"], ["DEPARTMENT", "finance", "fin"], ["DEPARTMENT", "accounts", "sup"], ["CLASSIFICATION", "officer", "adm"], ["PROFILE", "contract", "fin"], ["POSITION", "ao1", "gm"], ["EMPLOYEE", "e-ao1", "fin"]] as const;
    const org = makeOrg((o) => { o.employees.get("e-ao1")!.profileId = "contract"; });
    for (const [scopeType, scopeId, targetPositionId] of order) {
      org.rules.unshift(rule({ contextCode: "leave", scopeType, scopeId, targetPositionId }));
      expect(officer(org, "leave.vacation")).toBe(targetPositionId);
    }
  });
  it("a rule for an employment profile reaches only the people under it", () => {
    const org = makeOrg((o) => {
      o.employees.get("e-ao1")!.profileId = "contract";
      o.rules.push(rule({ contextCode: "leave", scopeType: "PROFILE", scopeId: "contract", targetPositionId: "gm" }));
    });
    expect(officer(org, "leave.vacation", "ao1")).toBe("gm");
    expect(officer(org, "leave.vacation", "ao2")).toBe("fin");
  });
  it("keeps a specific leave rule when only the everyday manager changes", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "leave.sick", scopeType: "ORGANIZATION", targetPositionId: "adm" }), rule({ contextCode: "administrative", scopeType: "EMPLOYEE", scopeId: "e-ao1", targetPositionId: "fin" })));
    expect(officer(org, "leave.sick")).toBe("adm");
    expect(officer(org, "leave.vacation")).toBe("fin");
  });
  it("lets a mandatory organisation rule beat an individual exception", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "leave", scopeType: "ORGANIZATION", targetPositionId: "gm", isMandatory: true }), rule({ contextCode: "leave.vacation", scopeType: "EMPLOYEE", scopeId: "e-ao1", targetPositionId: "fin" })));
    expect(officer(org, "leave.vacation")).toBe("gm");
  });
  it("reports a tie instead of choosing, and holds even an optional stage", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "leave", scopeType: "DEPARTMENT", scopeId: "accounts", targetPositionId: "fin" }), rule({ contextCode: "leave", scopeType: "DEPARTMENT", scopeId: "accounts", targetPositionId: "adm" })));
    expect(officer(org, "leave.vacation")).toBe("CONFLICT");
    expect(findRuleConflicts(org.rules, TODAY)).toHaveLength(1);
    expect(who(org, stage({ key: "a", mandatory: false }))).toBe("HELD");
  });
  it("uses a rule only between its dates", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "leave", scopeType: "ORGANIZATION", targetPositionId: "gm", effectiveFrom: d("2027-01-01") })));
    expect(officer(org, "leave")).toBe("sup");
    expect(resolveRelationship(org, { employeeId: "e-ao1", contextCode: "leave", at: d("2027-01-01") })).toMatchObject({ positionId: "gm", inherited: true });
  });
  it("chooses workflows by the same precedence", () => {
    const org = makeOrg((o) => o.rules.push(rule({ kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", templateId: "two-stage" }), rule({ kind: "WORKFLOW", contextCode: "leave", scopeType: "POSITION", scopeId: "ao2", templateId: "three-stage" })));
    const template = (e: string) => { const r = resolveRule(org, { kind: "WORKFLOW", contextCode: "leave.vacation", scope: subjectScope(org, e), at: TODAY }); return r.status === "FOUND" ? r.match.rule.templateId : r.status; };
    expect([template("e-ao1"), template("e-ao2")]).toEqual(["two-stage", "three-stage"]);
  });
  it("honours approver settings made before rules existed", () => {
    const org = makeOrg((o) => o.personOverrides.push({ employeeId: "e-ao1", userId: "u-gm", workflowKey: "leave", from: d("2026-01-01"), to: null }));
    expect(officer(org, "leave.vacation")).toBe("u-gm");
    expect(officer(org, "technical")).toBe("NONE");
  });
  it("finds circular reporting", () => {
    const { positions } = makeOrg();
    expect(wouldCreateReportingLoop(positions, "gm", "ao1")).toBe(true);
    expect(wouldCreateReportingLoop(positions, "ao1", "ao1")).toBe(true);
    expect(wouldCreateReportingLoop(positions, "ao1", "adm")).toBe(false);
  });
});

describe("fallback and escalation", () => {
  const gone = (...people: string[]) => (o: OrgSnapshot) => { o.absences.push(...people.map((p) => away(p))); };
  it("uses the usual officer when they are there", () => expect(who(makeOrg())).toBe("u-sup:PRIMARY"));
  it("uses temporary authority while the officer is away, naming both", () => {
    const org = makeOrg((o) => { gone("sup")(o); o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm" })); });
    const r = resolveStage(org, stage({ key: "a" }), request());
    expect(r).toMatchObject({ status: "RESOLVED", officers: [{ userId: "u-adm", capacity: "TEMPORARY", authorityReference: "TAC-2026-0042", onBehalfOf: { name: "Sam Uddin", positionTitle: "Accounts Supervisor" } }] });
  });
  it("moves up the line without cover, past several people who are away", () => {
    expect(who(makeOrg(gone("sup")))).toBe("u-fin:SUPERIOR");
    expect(who(makeOrg(gone("sup", "fin")))).toBe("u-gm:SUPERIOR");
  });
  it("holds when nobody is eligible, and never uses the Board", () => {
    expect(who(makeOrg(gone("sup", "fin", "gm")))).toBe("HELD");
    expect(who(makeOrg(gone("sup", "fin", "gm")), stage({ key: "a", mandatory: false }))).toBe("PASSED_OVER");
  });
  it("escalates along the request's own line, not the everyday one", () => {
    const org = makeOrg((o) => { gone("sup")(o); o.rules.push(rule({ contextCode: "leave", scopeType: "EMPLOYEE", scopeId: "e-sup", targetPositionId: "adm" })); });
    expect(who(org)).toBe("u-adm:SUPERIOR");
  });
  it("accepts an equivalent manager only with a signing authority", () => {
    const s = stage({ key: "a", fallback: ["PRIMARY", "EQUIVALENT"] });
    const r = request({ subjectEmployeeId: "e-ao2" });
    expect(who(makeOrg(gone("fin")), s, r)).toBe("HELD");
    expect(who(makeOrg((o) => { gone("fin")(o); o.authorities.push(authority({ holderType: "POSITION", holderId: "adm" })); }), s, r)).toBe("u-adm:EQUIVALENT");
    expect(who(makeOrg((o) => { gone("fin")(o); o.authorities.push(authority({ holderType: "POSITION", holderId: "adm", requestTypes: ["procurement"] })); }), s, r)).toBe("HELD");
  });
  it("follows the order the organisation sets", () => {
    const org = makeOrg((o) => { gone("sup")(o); o.policy.fallback = ["PRIMARY", "SUPERIOR", "TEMPORARY"]; o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm" })); });
    expect(who(org)).toBe("u-fin:SUPERIOR");
  });
  it("handles vacant seats, disabled accounts, suspension and separation", () => {
    expect(who(makeOrg((o) => { o.positions.get("sup")!.holderIds = []; }))).toBe("u-fin:SUPERIOR");
    expect(who(makeOrg((o) => { o.users.get("u-sup")!.isActive = false; }))).toBe("u-fin:SUPERIOR");
    for (const status of ["SUSPENDED", "TERMINATED"]) expect(who(makeOrg((o) => { o.employees.get("e-sup")!.status = status; }))).toBe("u-fin:SUPERIOR");
  });
  it("splits cover by function between several people", () => {
    const org = makeOrg((o) => { gone("sup")(o); o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm", requestTypes: ["leave.vacation"] }), cover({ fromUserId: "u-sup", toUserId: "u-clerk", requestTypes: ["leave.sick"], actions: ["ACKNOWLEDGE"] })); });
    expect(who(org)).toBe("u-adm:TEMPORARY");
    expect(who(org, stage({ key: "a", action: "ACKNOWLEDGE" }), request({ requestType: "leave.sick" }))).toBe("u-clerk:TEMPORARY");
  });
  it("respects cover limits, dates and revocation", () => {
    const withCover = (c: object) => who(makeOrg((o) => { gone("sup")(o); o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm", ...c })); }));
    expect(withCover({ maxDays: 3 })).toBe("u-fin:SUPERIOR");
    expect(withCover({ endsOn: d("2026-12-13") })).toBe("u-fin:SUPERIOR");
    expect(withCover({ revokedAt: TODAY })).toBe("u-fin:SUPERIOR");
    expect(withCover({ scopeType: "DEPARTMENT", scopeId: "admin" })).toBe("u-fin:SUPERIOR");
    expect(withCover({ scopeType: "DEPARTMENT", scopeId: "finance" })).toBe("u-adm:TEMPORARY");
  });
  it("never lets cover exceed the authority it came from", () => {
    const source = authority({ holderType: "USER", holderId: "u-sup", maxDays: 3 });
    const org = makeOrg((o) => { gone("sup")(o); o.authorities.push(source); o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm", sourceAuthorityId: source.id })); });
    expect(who(org)).toBe("u-fin:SUPERIOR");
    expect(who(org, undefined, request({ days: 2 }))).toBe("u-adm:TEMPORARY");
  });
  it("allows passing cover on only when that was permitted", () => {
    const chain = (allow: boolean) => {
      const first = cover({ fromUserId: "u-sup", toUserId: "u-adm", allowSubdelegation: allow });
      return makeOrg((o) => o.coverages.push(first, cover({ fromUserId: "u-adm", toUserId: "u-clerk", parentDelegationId: first.id })));
    };
    const task: ActorTask = { assigneeUserId: "u-clerk", capabilityCode: null, capacity: "TEMPORARY", onBehalfOfUserId: "u-sup", authorityReference: null, delegationId: null };
    for (const allow of [true, false]) {
      const org = chain(allow);
      expect(checkActor(org, "u-clerk", [], { ...task, delegationId: org.coverages[1]!.id }, { action: "APPROVE", request: request() }).ok).toBe(allow);
    }
  });
  it("finds circular cover", () => {
    const live = [cover({ fromUserId: "a", toUserId: "b" }), cover({ fromUserId: "b", toUserId: "c" })];
    const next = { fromUserId: "c", toUserId: "a", startsOn: d("2026-12-10"), endsOn: d("2026-12-12") };
    expect(wouldCreateCoverageLoop(live, next)).toBe(true);
    expect(wouldCreateCoverageLoop(live, { ...next, startsOn: d("2027-02-01"), endsOn: null })).toBe(false);
  });
  it("survives a circular chart", () => {
    const org = makeOrg((o) => { gone("sup", "fin", "gm")(o); o.positions.get("gm")!.reportsToPositionId = "sup"; });
    expect(who(org)).toBe("HELD");
  });
});

describe("separation of duties", () => {
  it("never routes a request to its own subject", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "leave", scopeType: "ORGANIZATION", targetPositionId: "fin" })));
    expect(who(org, undefined, request({ subjectEmployeeId: "e-fin" }))).not.toContain("u-fin");
  });
  it("finds someone else for an independent stage", () => {
    expect(who(makeOrg(), undefined, request(), new Set(["u-sup"]))).toBe("u-fin:SUPERIOR");
    expect(who(makeOrg(), stage({ key: "a", independent: true }), request({ initiatorUserId: "u-sup" }))).toBe("u-fin:SUPERIOR");
  });
  it("keeps out officers with a recorded conflict of interest", () => {
    const org = makeOrg((o) => o.rules.push(rule({ contextCode: "conflict_of_interest", scopeType: "EMPLOYEE", scopeId: "e-ao1", targetUserId: "u-sup" })));
    expect(who(org)).toBe("u-fin:SUPERIOR");
  });
  it("requires explicit authority when the organisation says so", () => {
    const org = makeOrg((o) => { o.policy.requireExplicitAuthority = true; });
    expect(who(org)).toBe("HELD");
    org.authorities.push(authority({ holderType: "POSITION", holderId: "fin", maxDays: 10 }));
    expect(who(org)).toBe("u-fin:SUPERIOR");
    expect(who(org, undefined, request({ days: 11 }))).toBe("HELD");
    expect(who(org, stage({ key: "a", selector: { kind: "AUTHORITY", contextCode: null } }))).toBe("u-fin:PRIMARY");
  });
});

describe("selectors and groups", () => {
  const committee = (o: OrgSnapshot) => { o.groups.set("g", { id: "g", name: "Leave Committee", isActive: true, members: ["fin", "adm", "gm"].map((p) => ({ positionId: p, userId: null, from: d("2026-01-01"), to: null, endedAt: null })) }); };
  it("resolves next-level manager, department head, position, user without employee, chain and pool", () => {
    const org = makeOrg();
    expect(who(org, stage({ key: "a", selector: { kind: "RELATIONSHIP", contextCode: null, level: 2 } }))).toBe("u-fin:PRIMARY");
    expect(who(org, stage({ key: "a", selector: { kind: "DEPARTMENT_HEAD" } }))).toBe("u-fin:PRIMARY");
    expect(who(org, stage({ key: "a", selector: { kind: "POSITION", positionId: "adm" } }))).toBe("u-adm:PRIMARY");
    expect(who(org, stage({ key: "a", selector: { kind: "USER", userId: "u-ext" } }))).toBe("u-ext:PRIMARY");
    expect(who(org, stage({ key: "a", selector: { kind: "CHAIN", positionIds: ["ao1", "adm"] } }))).toBe("u-adm:PRIMARY");
    expect(who(org, stage({ key: "a", selector: { kind: "CAPABILITY", capabilityCode: "leave.manage" } }))).toBe("null:POOL");
  });
  it("needs enough committee members", () => {
    const s = (mode: "ALL" | "MINIMUM" | "ANY", count?: number) => stage({ key: "a", selector: { kind: "GROUP", groupId: "g" }, decision: { mode, count } });
    const org = makeOrg((o) => { committee(o); o.absences.push(away("gm")); });
    expect(resolveStage(org, s("MINIMUM", 2), request())).toMatchObject({ status: "RESOLVED", required: 2 });
    expect(who(org, s("ALL"))).toBe("HELD");
    expect(who(org, s("ANY"))).toBe("u-fin:GROUP,u-adm:GROUP");
  });
});

describe("checks at the moment of decision", () => {
  const need = { action: "APPROVE" as const, request: request() };
  const task: ActorTask = { assigneeUserId: "u-sup", capabilityCode: null, delegationId: null, capacity: "PRIMARY", onBehalfOfUserId: null, authorityReference: null };
  it("lets the officer act, and nobody else", () => {
    expect(checkActor(makeOrg(), "u-sup", [], task, need).ok).toBe(true);
    expect(checkActor(makeOrg(), "u-adm", ["leave.manage"], task, need).ok).toBe(false);
  });
  it("refuses expired or revoked cover even when the task is still in the inbox", () => {
    const c = cover({ fromUserId: "u-sup", toUserId: "u-adm" });
    const t = { ...task, assigneeUserId: "u-adm", capacity: "TEMPORARY" as const, delegationId: c.id };
    expect(checkActor(makeOrg((o) => { o.coverages.push(c); }), "u-adm", [], t, need).ok).toBe(true);
    expect(checkActor(makeOrg((o) => { o.coverages.push({ ...c, revokedAt: TODAY }); }), "u-adm", [], t, need).ok).toBe(false);
    expect(checkActor(makeOrg((o) => { o.coverages.push({ ...c, endsOn: d("2026-12-13") }); }), "u-adm", [], t, need).ok).toBe(false);
  });
  it("refuses the subject, a disabled account and someone on leave", () => {
    expect(checkActor(makeOrg(), "u-ao1", [], { ...task, assigneeUserId: "u-ao1" }, need).ok).toBe(false);
    expect(checkActor(makeOrg((o) => { o.users.get("u-sup")!.isActive = false; }), "u-sup", [], task, need).ok).toBe(false);
    expect(checkActor(makeOrg((o) => { o.absences.push(away("sup")); }), "u-sup", [], task, need).ok).toBe(false);
  });
});

describe("stage graphs", () => {
  const run = (graph: WorkflowGraph, facts = {}) => {
    let r = advance(graph, initialState(graph), null, facts);
    const order: string[][] = [];
    while (r.started.length) { order.push(r.started.map((s) => s.key)); r = advance(graph, r.state, r.started.map((s) => ({ key: s.key, status: "DONE" as const })), facts); }
    return { order, ended: r.state.ended, outcome: finalOutcome(graph, r.state) };
  };
  it("runs none, one, two, three and five stages", () => {
    for (const count of [0, 1, 2, 3, 5]) {
      const g = linearGraph(Array.from({ length: count }, (_, i) => stage({ key: `s${i}` })));
      expect(run(g)).toEqual({ order: g.stages.map((s) => [s.key]), ended: true, outcome: count ? "APPROVED" : "NOTIFIED" });
    }
  });
  it("ends an acknowledgement route as acknowledged, not approved", () => {
    expect(run(linearGraph([stage({ key: "a", action: "ACKNOWLEDGE" }), stage({ key: "v", action: "VERIFY" })])).outcome).toBe("ACKNOWLEDGED");
  });
  it("skips a stage whose condition is not met", () => {
    const g = linearGraph([stage({ key: "a" }), stage({ key: "gm", condition: { match: "ALL", tests: [{ field: "days", op: "gt", value: 10 }] } })]);
    expect(run(g, { days: 5 }).order).toEqual([["a"]]);
    expect(run(g, { days: 15 }).order).toEqual([["a"], ["gm"]]);
  });
  it("branches, runs in parallel and joins", () => {
    const t = (from: string, to: string, condition: WorkflowGraph["transitions"][number]["condition"] = null, otherwise = false) => ({ from, to, condition, otherwise });
    const long = { match: "ALL" as const, tests: [{ field: "days", op: "gte" as const, value: 10 }] };
    const g: WorkflowGraph = { version: 1, stages: ["a", "x", "y", "z"].map((key) => stage({ key })), transitions: [t("start", "a"), t("a", "x", long), t("a", "y", long), t("a", "end", null, true), t("x", "z"), t("y", "z"), t("z", "end")] };
    expect(validateGraph(g).filter((i) => i.level === "error")).toEqual([]);
    expect(run(g, { days: 12 }).order).toEqual([["a"], ["x", "y"], ["z"]]);
    expect(run(g, { days: 2 })).toMatchObject({ order: [["a"]], ended: true });
    let r = advance(g, advance(g, initialState(g), null, { days: 12 }).state, [{ key: "a", status: "DONE" }], { days: 12 });
    r = advance(g, r.state, [{ key: "x", status: "DONE" }], { days: 12 });
    expect(r.started).toEqual([]);
    expect(() => advance(g, r.state, [{ key: "x", status: "DONE" }], {})).toThrow();
  });
  it("rejects circles, dead ends, loose stages and missing otherwise paths", () => {
    const base = linearGraph([stage({ key: "a" }), stage({ key: "b" })]);
    const errors = (g: WorkflowGraph) => validateGraph(g).filter((i) => i.level === "error").length;
    expect(errors(base)).toBe(0);
    expect(errors({ ...base, transitions: [...base.transitions, { from: "b", to: "a", condition: null, otherwise: false }] })).toBeGreaterThan(0);
    expect(errors({ ...base, transitions: base.transitions.filter((x) => x.from !== "b") })).toBeGreaterThan(0);
    expect(errors({ ...base, transitions: base.transitions.map((x) => (x.from === "a" ? { ...x, condition: { match: "ALL" as const, tests: [] } } : x)) })).toBeGreaterThan(0);
  });
});

describe("coverage while an officer is away", () => {
  const routes = ["ao1", "ao2", "clerk"].map((e) => ({ employeeId: `e-${e}`, requestType: "leave.vacation", stages: [stage({ key: "a" })] }));
  const assess = (change: (o: OrgSnapshot) => void = () => {}, user = "u-sup") => assessCoverage(makeOrg(change), { userId: user, from: d("2027-01-04"), to: d("2027-01-15"), routes });
  it("finds duties and the gap", () => {
    expect(assess()).toMatchObject({ hasDuties: true, affectedEmployees: 1, arranged: false, escalatedDays: 12, uncoveredDays: 0 });
    expect(assess(undefined, "u-clerk").hasDuties).toBe(false);
  });
  it("is content with full cover and shows a part left open", () => {
    expect(assess((o) => { o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm", startsOn: d("2027-01-04"), endsOn: d("2027-01-15") })); }).arranged).toBe(true);
    const part = assess((o) => { o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm", startsOn: d("2027-01-04"), endsOn: d("2027-01-08") })); });
    expect(part).toMatchObject({ arranged: false, escalatedDays: 7 });
    expect(part.periods.map((p) => [p.from, p.to])).toEqual([["2027-01-04", "2027-01-08"], ["2027-01-09", "2027-01-15"]]);
  });
  it("reports a substitute who is away too", () => {
    const r = assess((o) => { o.coverages.push(cover({ fromUserId: "u-sup", toUserId: "u-adm", startsOn: d("2027-01-04"), endsOn: d("2027-01-15") })); o.absences.push(away("adm", "2027-01-06", "2027-01-07")); });
    expect(r.conflicts).toHaveLength(1);
    expect(r.escalatedDays).toBe(2);
  });
  it("counts days nobody could sign", () => {
    expect(assess((o) => { o.policy.fallback = ["PRIMARY"]; }).uncoveredDays).toBe(12);
  });
});
