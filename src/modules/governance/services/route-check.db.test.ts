/**
 * The route check on real rows: the rule and conditions behind a route, a
 * whole department at once, a later day with a planned change, permission
 * holders, and nothing written.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { linearGraph } from "@/src/modules/governance/lib/graph";
import { stage } from "@/src/modules/governance/lib/fixture";
import type { Stage } from "@/src/modules/governance/lib/model";
import { makeDbOrg } from "@/src/modules/governance/services/db-fixture";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Route check (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let templates: typeof import("./templates");
  let impact: typeof import("./impact");
  let sets: typeof import("./change-sets");
  let linesOn: typeof import("../data/lines-on");
  let options: typeof import("../data/route-check");
  let snapshot: typeof import("../data/load-snapshot");
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    templates = await import("./templates");
    impact = await import("./impact");
    sets = await import("./change-sets");
    linesOn = await import("../data/lines-on");
    options = await import("../data/route-check");
    snapshot = await import("../data/load-snapshot");
  });

  async function setup(stages: Stage[]) {
    const o = await makeDbOrg(prisma);
    const actor = { userId: o.user.gm, organizationId: o.organizationId };
    const made = await templates.createTemplate(actor, { name: `Leave ${o.code}`, family: "leave", graph: linearGraph(stages) });
    if (!made.ok) throw new Error(made.message);
    const published = await templates.publishDraft(actor, { templateId: made.templateId, org: await snapshot.loadOrgSnapshot(o.organizationId) });
    if (!published.ok) throw new Error(published.message);
    await prisma.governanceRule.create({ data: { organizationId: o.organizationId, kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", templateId: made.templateId, effectiveFrom: new Date("2026-01-01"), createdByUserId: o.user.gm } });
    return { ...o, actor };
  }

  it("names the rule and the conditions, and answers for many people at once", async () => {
    const o = await setup([stage({ key: "a", name: "Supervisor" }), stage({ key: "b", name: "Head", condition: { match: "ALL", tests: [{ field: "days", op: "gt", value: 3 }] } })]);
    const ask = { requestType: "leave.vacation", days: 2 };
    const before = await prisma.workflowInstance.count();
    const one = await impact.simulateRequest(o.organizationId, { ...ask, employeeId: o.employee.ao1 });
    expect(one).toMatchObject({ message: null, why: `Chosen by the rule: Leave ${o.code} for the whole organisation (All leave).`, conditions: [{ about: "Head", met: false, here: "Working days requested: 2" }] });
    const many = await impact.routesFor(o.organizationId, [o.employee.ao1, o.employee.ao2, (await makeDbOrg(prisma)).employee.ao1], ask);
    expect(many.map((r) => r.employeeId)).toEqual([o.employee.ao1, o.employee.ao2]);
    expect(many[0]!.text).toBe(one.stages.filter((s) => s.result === "ASSIGN").map((s) => s.officers[0]!.name).join(", then "));
    expect((await impact.routesFor(o.organizationId, [o.employee.ao1], { requestType: "overtime" }))[0]).toMatchObject({ state: "NONE", text: "No workflow has been set for this request." });
    expect(await prisma.workflowInstance.count()).toBe(before);
    const contexts = [...(await snapshot.loadOrgSnapshot(o.organizationId)).contexts.values()];
    const found = await options.loadRouteCheckOptions(o.organizationId, contexts);
    expect(found.types.map((t) => t.code)).toContain("leave.vacation");
    expect(found.types.map((t) => t.code)).not.toContain("overtime");
    expect(found.asks).toEqual([]);
  });

  it("follows a planned change from its first day only", async () => {
    const o = await setup([stage({ key: "a", name: "Supervisor" })]);
    const made = await sets.addToChangeSet(o.actor, { id: null, title: "Spring moves", lines: [{ positionId: o.seat.ao1, reportsToPositionId: o.seat.fin }] }, "2099-01-05");
    if (!made.ok) throw new Error(made.message);
    const row = await prisma.orgChangeSet.update({ where: { id: made.id }, data: { effectiveOn: new Date("2099-02-01") } });
    expect(await sets.submitChangeSet(o.actor, { id: made.id, seen: row.updatedAt.toISOString() }, "2099-01-05")).toMatchObject({ ok: true });
    const on = async (day: string) => (await impact.routesFor(o.organizationId, [o.employee.ao1], { requestType: "leave.vacation", days: 1, asOf: new Date(`${day}T00:00:00.000Z`) }))[0]!.text;
    const first = await on("2099-01-31"), after = await on("2099-02-01");
    expect(after).not.toBe(first);
  });

  it("loads who holds the permission a live workflow asks for", async () => {
    const code = "test.route.sign";
    const permission = await prisma.permission.upsert({ where: { code }, update: {}, create: { code, name: "Sign test routes", moduleKey: "hr" } });
    const o = await setup([stage({ key: "a", name: "Anyone who can", selector: { kind: "CAPABILITY", capabilityCode: code } })]);
    const ask = { requestType: "leave.vacation", days: 1, employeeId: o.employee.ao1 };
    expect((await impact.simulateRequest(o.organizationId, ask)).held).toBe(true);
    const role = await prisma.role.create({ data: { code: `SIGN_${o.code}`, name: `Sign ${o.code}`, permissions: { create: { permissionId: permission.id } } } });
    await prisma.userRole.create({ data: { userId: o.user.adm, roleId: role.id } });
    expect((await impact.simulateRequest(o.organizationId, ask)).held).toBe(false);
    expect((await impact.routesFor(o.organizationId, [o.employee.ao1], ask))[0]!.state).toBe("OK");
  });

  it("dates each line from what was recorded", async () => {
    const o = await makeDbOrg(prisma);
    await prisma.position.update({ where: { id: o.seat.ao1 }, data: { reportsToPositionId: o.seat.fin } });
    await prisma.employeeAssignment.updateMany({ where: { employeeId: o.employee.ao2 }, data: { reportsToPositionId: o.seat.gm } });
    await prisma.reportingLineHistory.updateMany({ where: { OR: [{ positionId: o.seat.ao1 }, { assignment: { employeeId: o.employee.ao2 } }] }, data: { replacedAt: new Date("2099-03-04T15:00:00Z") } });
    const dates = await linesOn.currentLineDates(o.organizationId);
    expect(dates.positions[o.seat.ao1]).toBe("2099-03-04");
    expect(dates.people[o.employee.ao2]).toBe("2099-03-04");
    expect(dates.positions[o.seat.sup]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
