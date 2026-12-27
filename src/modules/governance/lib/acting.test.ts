import { describe, expect, it } from "vitest";

import { actingAuthority, authoritiesOf, checkActor, resolveStage, type ActorTask } from "./authority";
import { assessCoverage } from "./coverage";
import { actIn, authority, away, cover, d, makeOrg, request, stage } from "./fixture";
import type { Authority, OrgSnapshot, Stage } from "./model";
import { signatureStatement } from "./statement";

/** Femi Noel (fin) is asked. Sam Uddin (sup) acts in that position. */
const asked = stage({ key: "a", selector: { kind: "POSITION", positionId: "fin" } });
const resolve = (org: OrgSnapshot, r = request(), s: Stage = asked) => resolveStage(org, s, r);
const who = (org: OrgSnapshot, r = request(), s: Stage = asked) => {
  const found = resolve(org, r, s);
  return found.status === "RESOLVED" ? found.officers.map((o) => `${o.userId}:${o.capacity}`).join() : found.status;
};
const acting = (grant: Partial<Authority> | null = {}, change: (org: OrgSnapshot) => void = () => {}) =>
  makeOrg((o) => {
    const id = actIn(o, "sup", "fin");
    if (grant) o.authorities.push(authority({ holderType: "ACTING", holderId: id, reference: "SA-ACT", ...grant }));
    change(o);
  });
const finAway = (o: OrgSnapshot) => { o.absences.push(away("fin")); };
const vacant = (o: OrgSnapshot) => { const seat = o.positions.get("fin")!; seat.holderIds = seat.holderIds.filter((h) => h !== "e-fin"); o.employees.get("e-fin")!.positionId = null; };

describe("acting officers", () => {
  it("leaves the usual holder in charge while they are at work", () => expect(who(acting())).toBe("u-fin:PRIMARY"));
  it("signs when the usual holder is away, before cover", () => {
    const org = acting({}, (o) => { finAway(o); o.coverages.push(cover({ fromUserId: "u-fin", toUserId: "u-adm" })); });
    expect(who(org)).toBe("u-sup:ACTING");
    expect(resolve(org)).toMatchObject({ officers: [{ positionId: "fin", authorityReference: "SA-ACT", onBehalfOf: { userId: "u-fin" } }] });
  });
  it("signs in a vacant seat", () => expect(who(acting({}, vacant))).toBe("u-sup:ACTING"));
  it("signs nothing without being given it, and says why", () => {
    for (const absent of [finAway, vacant]) {
      const found = resolve(acting(null, absent));
      expect(found).toMatchObject({ status: "RESOLVED", officers: [{ userId: "u-gm", capacity: "SUPERIOR" }] });
      expect(found.trace.map((t) => t.note).join()).toContain("was not given signing authority");
    }
  });
  it("keeps to the action, type, people, size and dates it was given", () => {
    const no: Partial<Authority>[] = [{ actions: ["REVIEW"] }, { requestTypes: ["leave.sick"] }, { scopeType: "DEPARTMENT", scopeId: "admin" }, { maxDays: 3 }, { revokedAt: d("2026-12-13") }];
    for (const grant of no) expect(who(acting(grant, finAway))).toBe("u-gm:SUPERIOR");
    expect(who(acting({ maxDays: 5, scopeType: "DEPARTMENT", scopeId: "accounts" }, finAway))).toBe("u-sup:ACTING");
    const later = acting({}, (o) => { o.absences.push(away("fin", "2026-12-10", "2027-01-20")); });
    expect(who(later, request({ asOf: d("2026-12-31") }))).toBe("u-sup:ACTING");
    expect(who(later, request({ asOf: d("2027-01-01") }))).toBe("u-gm:SUPERIOR");
  });
  it("never signs their own request, or the request of the person they stand in for", () => {
    expect(who(acting({}, finAway), request({ subjectEmployeeId: "e-sup" }))).toBe("u-gm:SUPERIOR");
    expect(who(acting({}, finAway), request({ subjectEmployeeId: "e-fin" }))).toBe("u-gm:SUPERIOR");
  });
  it("does not step in for a conflict of interest", () => {
    expect(resolveStage(acting(), asked, request(), new Set(["u-fin"]))).toMatchObject({ officers: [{ userId: "u-gm" }] });
  });
  it("gets none of the position's standing authorities", () => {
    const org = acting(null, (o) => { o.authorities.push(authority({ holderType: "POSITION", holderId: "fin" })); });
    expect(authoritiesOf(org, "u-sup", d("2026-12-14"))).toEqual([]);
    expect(authoritiesOf(org, "u-fin", d("2026-12-14"))).toHaveLength(1);
  });
  it("is found when a stage looks up the line for a signing authority, by a list, and as a superior", () => {
    const org = acting({}, finAway);
    expect(who(org, request({ subjectEmployeeId: "e-ao2" }), stage({ key: "a", selector: { kind: "AUTHORITY", contextCode: null } }))).toBe("u-sup:ACTING");
    expect(who(org, request(), stage({ key: "a", selector: { kind: "CHAIN", positionIds: ["fin", "gm"] } }))).toBe("u-sup:ACTING");
    const up = makeOrg((o) => { o.authorities.push(authority({ holderType: "ACTING", holderId: actIn(o, "adm", "fin") })); o.absences.push(away("sup"), away("fin")); });
    expect(who(up, request(), stage({ key: "a" }))).toBe("u-adm:ACTING");
  });
  it("sits for a committee seat only when given it", () => {
    const committee = (o: OrgSnapshot) => { o.groups.set("g", { id: "g", name: "Panel", isActive: true, members: ["gm", "fin"].map((positionId) => ({ positionId, userId: null, from: d("2026-01-01"), to: null, endedAt: null })) }); };
    const all = stage({ key: "a", selector: { kind: "GROUP", groupId: "g" }, decision: { mode: "ALL" } });
    expect(who(acting({}, (o) => { vacant(o); committee(o); }), request(), all)).toBe("u-gm:GROUP,u-sup:ACTING");
    expect(who(acting(null, (o) => { vacant(o); committee(o); }), request(), all)).toBe("u-gm:GROUP");
    expect(who(acting(null, (o) => { finAway(o); committee(o); }), request(), all)).toBe("HELD");
  });
  it("checks the appointment and what it gives again at the decision", () => {
    const task: ActorTask = { assigneeUserId: "u-sup", capabilityCode: null, delegationId: null, capacity: "ACTING", onBehalfOfUserId: "u-fin", authorityReference: "SA-ACT" };
    const may = (org: OrgSnapshot, r = request()) => checkActor(org, "u-sup", [], task, { action: "APPROVE", request: r }).ok;
    expect(may(acting({}, finAway))).toBe(true);
    expect(may(acting(null, finAway))).toBe(false);
    expect(may(acting({ revokedAt: d("2026-12-13") }, finAway))).toBe(false);
    expect(may(acting({}, finAway), request({ days: 5, asOf: d("2027-01-02") }))).toBe(false);
    expect(may(acting({ maxDays: 2 }, finAway))).toBe(false);
  });
  it("counts an appointment that starts later as cover for those days", () => {
    const org = makeOrg((o) => {
      o.authorities.push(authority({ holderType: "ACTING", holderId: "later", effectiveFrom: d("2027-01-04") }));
      o.acting.push({ id: "later", employeeId: "e-sup", positionId: "fin", from: d("2027-01-04"), to: d("2027-01-08") });
    });
    const report = assessCoverage(org, { userId: "u-fin", from: d("2027-01-04"), to: d("2027-01-10"), routes: [{ employeeId: "e-ao2", requestType: "leave", stages: [asked] }] });
    expect(report.periods.map((p) => [p.from, p.to, p.by[0]?.capacity])).toEqual([["2027-01-04", "2027-01-08", "ACTING"], ["2027-01-09", "2027-01-10", "SUPERIOR"]]);
    expect(actingAuthority(org, org.acting[0]!, { action: "APPROVE", request: request() })).toBeNull();
  });
  it("signs as acting, never as the holder", () => {
    expect(signatureStatement("APPROVE", { name: "Sam Uddin", positionTitle: "Finance Manager" }, { capacity: "ACTING", onBehalfOf: null, authorityReference: "SA-ACT" })).toBe("Approved by Sam Uddin, acting Finance Manager, under SA-ACT.");
  });
});
