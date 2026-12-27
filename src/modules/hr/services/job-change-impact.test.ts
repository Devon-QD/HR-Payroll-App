import { describe, expect, it, vi } from "vitest";

import { authority, d, makeOrg } from "@/src/modules/governance/lib/fixture";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { approvalImpact, authorityImpact, reportingImpact, withChange } = await import("./job-change-impact");

const move = (positionId: string, departmentId: string, over: object = {}) => ({ placement: "MOVE" as const, departmentId, positionId, reportsToPositionId: null, from: "2027-01-04", to: null, ...over });
const beside = (positionId: string, departmentId: string) => ({ placement: "BESIDE" as const, departmentId, positionId, reportsToPositionId: null, from: "2027-01-04", to: "2027-01-31" });

describe("the organisation after the change", () => {
  it("a move empties the old seat, fills the new one and drops their own line", () => {
    const org = makeOrg((o) => { o.employees.get("e-ao1")!.reportsToPositionId = "adm"; });
    const after = withChange(org, "e-ao1", move("ao2", "accounts"));
    expect(after.positions.get("ao1")!.holderIds).toEqual([]);
    expect(after.positions.get("ao2")!.holderIds).toEqual(["e-ao1", "e-ao2"]);
    expect(after.employees.get("e-ao1")).toMatchObject({ positionId: "ao2", reportsToPositionId: null });
    // What was read is not changed.
    expect(org.positions.get("ao1")!.holderIds).toEqual(["e-ao1"]);
  });
  it("an extra position leaves their own alone and does not displace the holder", () => {
    const after = withChange(makeOrg(), "e-sup", beside("fin", "finance"));
    expect(after.employees.get("e-sup")).toMatchObject({ positionId: "sup", secondaryPositionIds: ["fin"] });
    expect(after.positions.get("fin")!.holderIds).toEqual(["e-fin", "e-sup"]);
    expect(after.positions.get("sup")!.holderIds).toEqual(["e-sup"]);
  });
});

describe("who reports to whom", () => {
  it("warns when the people left behind have nobody above them", () => {
    const org = makeOrg(), seat = move("adm", "admin");
    const said = reportingImpact(org, withChange(org, "e-sup", seat), "e-sup", seat);
    expect(said.state).toBe("RISK");
    expect(said.text).toContain("which nobody will hold");
    expect(said.lines!.join()).toMatch(/Ana.*nobody above them/);
  });
  it("says when a line set just for them ends", () => {
    const org = makeOrg((o) => { o.employees.get("e-ao1")!.reportsToPositionId = "adm"; }), seat = move("ao2", "accounts");
    expect(reportingImpact(org, withChange(org, "e-ao1", seat), "e-ao1", seat).text).toContain("set just for them ends");
  });
  it("acting keeps their own line and names who answers to them meanwhile", () => {
    const org = makeOrg(), seat = beside("fin", "finance");
    const said = reportingImpact(org, withChange(org, "e-sup", seat), "e-sup", seat);
    expect(said.state).toBe("AUTO");
    expect(said.text).toMatch(/^They keep answering to Finance Manager/);
  });
});

it("leave: says whose changes, and warns when nobody could sign", () => {
  const change = (employeeId: string, worse = false) => ({ employeeId, employee: employeeId, requestType: "Sick leave", before: "A", after: "B", worse });
  expect(approvalImpact([], "me").state).toBe("SAME");
  expect(approvalImpact([change("me")], "me")).toMatchObject({ state: "AUTO", text: expect.stringMatching(/^Their own leave goes/) });
  expect(approvalImpact([change("a"), change("b", true)], "me")).toMatchObject({ state: "RISK", text: expect.stringMatching(/^The leave of 2 other people/), lines: [expect.stringMatching(/^b,/), expect.stringMatching(/^a,/)] });
});

describe("signing authority", () => {
  const org = makeOrg((o) => { o.authorities = [authority({ holderType: "POSITION", holderId: "sup", reference: "SA-1" }), authority({ holderType: "POSITION", holderId: "fin", reference: "SA-2" }), authority({ holderType: "USER", holderId: "u-sup", reference: "SA-3" }), authority({ holderType: "POSITION", holderId: "fin", reference: "SA-4", effectiveTo: d("2026-12-20") })]; });
  it("follows the position on a move; one in their own name has to be looked at", () => {
    const said = authorityImpact(org, "e-sup", move("fin", "finance"), "2027-01-04");
    expect(said.state).toBe("HAND");
    expect(said.lines).toEqual(["Gains Leave approval (SA-2)", "Loses Leave approval (SA-1)", expect.stringContaining("Keeps Leave approval (SA-3)")]);
  });
  it("acting adds and takes nothing away", () => {
    const said = authorityImpact(org, "e-sup", beside("fin", "finance"), "2027-01-04");
    expect(said).toMatchObject({ state: "AUTO", lines: ["Gains Leave approval (SA-2)", expect.stringContaining("Keeps")] });
    expect(said.text).toContain("ends after");
  });
  it("an acting appointment brings only what was given for it", () => {
    const seat = { ...beside("fin", "finance"), actingId: "jc1" };
    expect(authorityImpact(org, "e-sup", seat, "2027-01-04")).toMatchObject({ state: "HAND", text: expect.stringContaining("does not let them sign") });
    const given = { ...org, authorities: [...org.authorities, authority({ holderType: "ACTING", holderId: "jc1", reference: "SA-5" })] };
    expect(authorityImpact(given, "e-sup", seat, "2027-01-04")).toMatchObject({ state: "AUTO", lines: ["Leave approval (SA-5)"] });
    expect(withChange(given, "e-sup", seat)).toMatchObject({ acting: [{ id: "jc1", positionId: "fin" }] });
  });
});
