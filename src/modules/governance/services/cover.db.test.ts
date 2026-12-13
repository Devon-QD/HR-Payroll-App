/** Templates, rules, authority and leave cover on a THROW-AWAY database. */
import { beforeAll, describe, expect, it } from "vitest";

import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import { DEFAULT_POLICY, type Stage } from "@/src/modules/governance/lib/model";
import { day, makeDbOrg, NOW, type Who } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("governance set-up and leave cover (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  let checks: typeof import("./leave-checks");
  let engine: typeof import("./engine");
  let loader: typeof import("@/src/modules/governance/data/load-snapshot");
  let policy: typeof import("./policy");
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    templates = await import("./templates");
    setup = await import("./authority-setup");
    checks = await import("./leave-checks");
    engine = await import("./engine");
    loader = await import("@/src/modules/governance/data/load-snapshot");
    policy = await import("./policy");
  });

  async function ready(stages: Stage[] = [stage({ key: "a" })]) {
    const o = await makeDbOrg(prisma);
    const actor = (who: Who) => ({ userId: o.user[who], organizationId: o.organizationId });
    const org = () => loader.loadOrgSnapshot(o.organizationId);
    const made = await templates.createTemplate(actor("gm"), { name: "Leave", family: "leave", graph: linearGraph(stages) });
    if (!made.ok) throw new Error(made.message);
    expect(await templates.publishDraft(actor("gm"), { templateId: made.templateId, org: await org() })).toMatchObject({ ok: true });
    const rule = { kind: "WORKFLOW" as const, contextCode: "leave", scopeType: "ORGANIZATION" as const, scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01") };
    expect(await setup.setRules(actor("gm"), [rule])).toMatchObject({ ok: true });
    const cover = (by: Who, from: Who, to: Who, extra: object = {}, admin = false) =>
      setup.grantCover(actor(by), { fromUserId: o.user[from], toUserId: o.user[to], actions: ["APPROVE"], requestTypes: ["leave"], startsOn: day("2027-01-04"), endsOn: day("2027-01-15"), reason: "Vacation", ...extra }, admin);
    const need = (id: string) => prisma.authorityCoverageRequirement.findUnique({ where: { leaveRequestId: id } });
    return { o, actor, org, templateId: made.templateId, cover, need };
  }

  it("keeps an open request on its own version after a new one is published", async () => {
    const t = await ready();
    const published = await templates.loadPublished(t.o.organizationId);
    const first = published.get(t.templateId)!;
    const request = await t.o.leave("ao1");
    const { instanceId } = await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: request.id, definitionId: first.definitionId, startedByUserId: t.o.user.ao1, now: NOW }));
    await templates.saveDraft(t.actor("gm"), { templateId: t.templateId, graph: linearGraph([stage({ key: "a" }), stage({ key: "b", selector: { kind: "DEPARTMENT_HEAD" } })]) });
    expect(await templates.publishDraft(t.actor("gm"), { templateId: t.templateId, org: await t.org() })).toMatchObject({ ok: true });
    expect((await templates.loadPublished(t.o.organizationId)).get(t.templateId)).toMatchObject({ version: 2 });
    expect(await prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } })).toMatchObject({ definitionId: first.definitionId });
  });

  it("refuses to publish a broken draft, and a stale save", async () => {
    const t = await ready();
    const saved = await templates.saveDraft(t.actor("gm"), { templateId: t.templateId, graph: linearGraph([stage({ key: "a", selector: { kind: "POSITION", positionId: "gone" } })]) });
    expect(await templates.publishDraft(t.actor("gm"), { templateId: t.templateId, org: await t.org() })).toMatchObject({ ok: false });
    expect(await templates.saveDraft(t.actor("gm"), { templateId: t.templateId, graph: linearGraph([]), expectedUpdatedAt: "2020-01-01T00:00:00.000Z" })).toMatchObject({ ok: false });
    expect(saved).toMatchObject({ ok: true });
    expect(templates.parseGraph({ stages: [{ key: "x", action: "DELETE_ALL" }], transitions: [] })).toBeNull();
  });

  it("switches a scheduled version on once", async () => {
    const t = await ready();
    await templates.saveDraft(t.actor("gm"), { templateId: t.templateId, graph: linearGraph([stage({ key: "z" })]) });
    const soon = new Date(Date.now() + 3_600_000);
    expect(await templates.publishDraft(t.actor("gm"), { templateId: t.templateId, org: await t.org(), effectiveFrom: soon })).toMatchObject({ ok: true });
    await Promise.all([templates.activateScheduledTemplates(new Date(+soon + 1)), templates.activateScheduledTemplates(new Date(+soon + 1))]);
    expect(await prisma.workflowDefinition.count({ where: { sourceKey: t.templateId } })).toBe(2);
  });

  it("ends the old rule instead of editing it, and resets to the inherited one", async () => {
    const t = await ready();
    const rule = (to: Who, from: string) => ({ kind: "RELATIONSHIP" as const, contextCode: "leave", scopeType: "EMPLOYEE" as const, scopeId: t.o.employee.ao1, targetPositionId: t.o.seat[to], effectiveFrom: day(from) });
    await setup.setRules(t.actor("gm"), [rule("fin", "2026-01-01")]);
    await setup.setRules(t.actor("gm"), [rule("adm", "2026-12-01")]);
    const rows = await prisma.governanceRule.findMany({ where: { scopeId: t.o.employee.ao1 }, orderBy: { effectiveFrom: "asc" } });
    expect(rows.map((r) => [r.targetPositionId, r.effectiveTo?.toISOString().slice(0, 10) ?? null])).toEqual([[t.o.seat.fin, "2026-11-30"], [t.o.seat.adm, null]]);
    expect(await setup.endRules(t.actor("gm"), [rows[1]!.id])).toMatchObject({ ok: true });
    const other = await makeDbOrg(prisma);
    expect(await setup.setRules(t.actor("gm"), [{ ...rule("fin", "2026-12-01"), targetPositionId: other.seat.fin }])).toMatchObject({ ok: false });
    expect(await setup.endRules({ userId: other.user.gm, organizationId: other.organizationId }, [rows[0]!.id])).toMatchObject({ ok: false });
  });

  it("lets only the right people arrange cover, inside the source authority, without circles", async () => {
    const t = await ready();
    expect(await t.cover("ao2", "fin", "adm")).toMatchObject({ ok: false });
    expect(await t.cover("fin", "fin", "adm")).toMatchObject({ ok: false });
    expect(await t.cover("adm", "fin", "adm", {}, true)).toMatchObject({ ok: false });
    expect(await t.cover("gm", "fin", "adm", { endsOn: day("2027-01-01") })).toMatchObject({ ok: false });
    const year = 2027;
    expect(await t.cover("gm", "fin", "adm")).toMatchObject({ ok: true, reference: `TAC-${year}-0001` });
    expect(await t.cover("gm", "adm", "fin")).toMatchObject({ ok: false });
    const granted = await setup.grantAuthority(t.actor("gm"), { name: "Short leave", holderType: "POSITION", holderId: t.o.seat.sup, actions: ["APPROVE"], requestTypes: ["leave.vacation"], scopeType: "ORGANIZATION", scopeId: null, maxDays: 5, effectiveFrom: day("2026-01-01"), canDelegate: true });
    expect(granted).toMatchObject({ ok: true });
    expect(await setup.grantAuthority(t.actor("gm"), { name: "Me", holderType: "POSITION", holderId: t.o.seat.gm, actions: ["APPROVE"], requestTypes: ["leave"], scopeType: "ORGANIZATION", scopeId: null, effectiveFrom: day("2026-01-01") })).toMatchObject({ ok: false });
    const source = await prisma.signingAuthority.findFirstOrThrow({ where: { organizationId: t.o.organizationId } });
    expect(await t.cover("sup", "sup", "adm", { sourceAuthorityId: source.id })).toMatchObject({ ok: false });
    expect(await t.cover("sup", "sup", "adm", { sourceAuthorityId: source.id, requestTypes: ["leave.vacation"], maxDays: 5 })).toMatchObject({ ok: true });
  });

  it("asks for cover when an officer applies, accepts it, and notices later changes", async () => {
    const t = await ready();
    const request = await t.o.leave("fin", { from: "2027-01-04", to: "2027-01-15", days: 10 });
    expect(await checks.syncLeaveCover(request.id)).toEqual({ status: "FALLBACK" });
    const asked = await prisma.governanceOutbox.findMany({ where: { organizationId: t.o.organizationId, topic: "COVERAGE_REQUEST" } });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.payload).toMatchObject({ userIds: [t.o.user.gm] });
    await checks.syncLeaveCover(request.id);
    expect(await prisma.governanceOutbox.count({ where: { organizationId: t.o.organizationId, topic: "COVERAGE_REQUEST" } })).toBe(1);
    expect(await prisma.workflowDelegation.count({ where: { organizationId: t.o.organizationId } })).toBe(0);

    await t.cover("gm", "fin", "adm", { leaveRequestId: request.id });
    expect(await checks.syncLeaveCover(request.id)).toEqual({ status: "COVERED" });
    // Extended: the cover is not lengthened, and the new days are asked about.
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { endDate: day("2027-01-20") } });
    expect(await checks.syncLeaveCover(request.id)).toEqual({ status: "FALLBACK" });
    const cover = () => prisma.workflowDelegation.findFirstOrThrow({ where: { organizationId: t.o.organizationId } });
    expect((await cover()).endsOn).toEqual(day("2027-01-15"));
    expect((await t.need(request.id))!.assessment).toMatchObject({ escalatedDays: 5 });
    // Back early, then cancelled altogether.
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { status: "APPROVED", returnConfirmedAt: new Date("2027-01-11T13:00:00Z") } });
    expect(await checks.syncLeaveCover(request.id)).toEqual({ status: "CANCELLED" });
    expect(await cover()).toMatchObject({ endsOn: day("2027-01-10"), revokedAt: null });
    await prisma.leaveRequest.update({ where: { id: request.id }, data: { status: "CANCELLED" } });
    await checks.syncLeaveCover(request.id);
    expect((await cover()).revokedAt).not.toBeNull();
  });

  it("does not ask when the person signs for nobody", async () => {
    const t = await ready();
    const request = await t.o.leave("ao1");
    expect(await checks.syncLeaveCover(request.id)).toBeNull();
    expect(await t.need(request.id)).toBeNull();
  });

  it("stops the last approval without cover or staff, only when the organisation asks", async () => {
    const t = await ready();
    const request = await t.o.leave("fin", { from: "2027-01-04", to: "2027-01-15", days: 10 });
    const definition = (await templates.loadPublished(t.o.organizationId)).get(t.templateId)!.definitionId;
    const { instanceId } = await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: request.id, definitionId: definition, startedByUserId: t.o.user.fin }));
    const approve = async () => engine.decideTask({ taskId: (await prisma.workflowTask.findFirstOrThrow({ where: { instanceId, status: "PENDING" } })).id, organizationId: t.o.organizationId, actorUserId: t.o.user.gm, decision: "COMPLETE" });
    const set = (p: object) => prisma.$transaction((tx) => policy.saveGovernancePolicy(tx, t.o.organizationId, { ...DEFAULT_POLICY, ...p }));
    await set({ coverageBeforeFinalApproval: true });
    expect(await approve()).toMatchObject({ ok: false, message: expect.stringContaining("Signing cover") });
    expect(await prisma.workflowDecision.count({ where: { instanceId } })).toBe(0);
    await prisma.department.update({ where: { id: t.o.depts.finance }, data: { minimumOnDuty: 1 } });
    await set({ enforceStaffing: true });
    expect(await approve()).toMatchObject({ ok: false, message: expect.stringContaining("The department needs 1") });
    await set({});
    expect(await approve()).toMatchObject({ ok: true, outcome: "APPROVED" });
  });
});
