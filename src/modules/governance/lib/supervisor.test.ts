/** Everything that asks for a person's supervisor gets the same answer approvals do. */
import { describe, expect, it } from "vitest";

import { actIn, makeOrg, TODAY } from "./fixture";
import { routeSteps } from "../services/earlier-route";
import { supervisorOf } from "./supervisor";

const boss = (o = makeOrg(), who = "ao1") => supervisorOf(o, `e-${who}`, TODAY);

describe("supervisorOf", () => {
  it("is the person above them, by their own line, whatever their title", () => {
    expect(boss()).toMatchObject({ userId: "u-sup", passed: 0, isActing: false });
    expect(boss(makeOrg(), "ao2")).toMatchObject({ userId: "u-fin" });
    expect(boss(makeOrg((o) => { o.employees.get("e-ao1")!.reportsToPositionId = "adm"; }))).toMatchObject({ userId: "u-adm" });
  });
  it("passes over someone who cannot sign in or is not working here", () => {
    expect(boss(makeOrg((o) => { o.users.get("u-sup")!.isActive = false; }))).toMatchObject({ userId: "u-fin" });
    expect(boss(makeOrg((o) => { o.employees.get("e-sup")!.status = "SUSPENDED"; }))).toMatchObject({ userId: "u-fin" });
  });
  it("says why there is nobody", () => {
    expect(boss(makeOrg(), "gm")).toMatchObject({ why: "NO_REPORTING_LINE" });
    expect(supervisorOf(makeOrg(), "e-nobody", TODAY)).toMatchObject({ why: "NO_POSITION" });
  });
  it("agrees with where a request goes", () => {
    const o = makeOrg((x) => actIn(x, "ao2", "sup"));
    const [step] = routeSteps(o, { employeeId: "e-ao1", requestType: "leave.vacation", steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR" }], pool: "leave.manage", at: TODAY });
    expect(step).toMatchObject({ source: "PERSON", userId: (boss(o) as { userId: string }).userId });
  });
});
