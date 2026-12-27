/** A second person before a workflow is published, against a THROW-AWAY database. */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import { day, makeDbOrg, type Who } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("review before publishing (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let templates: typeof import("./templates");
  let review: typeof import("./workflow-review");
  let impact: typeof import("./impact");
  let setup: typeof import("./authority-setup");
  let policy: typeof import("./policy");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    [templates, review, impact, setup, policy] = await Promise.all([import("./templates"), import("./workflow-review"), import("./impact"), import("./authority-setup"), import("./policy")]);
  });

  /** `publishers` may publish workflows. */
  async function ready(publishers: Who[], needsReview = true) {
    const o = await makeDbOrg(prisma);
    const { organizationId } = o;
    const permission = await prisma.permission.upsert({ where: { code: review.PUBLISH }, update: {}, create: { code: review.PUBLISH, name: "Publish workflows", moduleKey: "governance" } });
    const role = await prisma.role.create({ data: { code: `PUB_${randomUUID().slice(0, 8)}`, name: "Publisher", permissions: { create: { permissionId: permission.id } } } });
    for (const who of publishers) await prisma.userRole.create({ data: { userId: o.user[who], roleId: role.id } });
    const actor = (who: Who) => ({ userId: o.user[who], organizationId });
    if (needsReview) await prisma.$transaction(async (tx) => policy.saveGovernancePolicy(tx, organizationId, { ...(await policy.getGovernancePolicy(organizationId, tx)), approveWorkflowChanges: true }));
    const made = await templates.createTemplate(actor("gm"), { name: "Vacation", family: "leave", graph: linearGraph([stage({ key: "a" })]) });
    if (!made.ok) throw new Error(made.message);
    const { templateId } = made;
    const org = () => loadOrgSnapshot(organizationId);
    const version = (status: "DRAFT" | "SUBMITTED" | "ACTIVE" | "SCHEDULED") => prisma.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: templates.templateKey(templateId), status } });
    const send = async (who: Who = "gm", from: Date | null = null) => review.submitDraft(actor(who), { templateId, org: await org(), effectiveFrom: from, impact: null });
    const decide = async (who: Who, approve: boolean, note = "", seen?: string) => {
      const v = await version("SUBMITTED");
      return review.decideVersion(actor(who), { versionId: v?.id ?? "", approve, note, seen: seen ?? v?.updatedAt.toISOString() ?? "", org: await org(), impact: null });
    };
    const use = (contextCode: string) => setup.setRules(actor("gm"), [{ kind: "WORKFLOW", contextCode, scopeType: "ORGANIZATION", scopeId: null, templateId, effectiveFrom: day("2026-01-01"), reason: "Test" }]);
    return { o, actor, templateId, org, version, send, decide, use };
  }

  it("publishes directly while the organisation has not asked for a second person", async () => {
    const t = await ready(["gm", "fin"], false);
    expect(await templates.publishDraft(t.actor("gm"), { templateId: t.templateId, org: await t.org() })).toMatchObject({ ok: true });
  });

  it("waits for someone else, who can decline it with a reason or approve it", async () => {
    const t = await ready(["gm", "fin"]);
    expect(await templates.publishDraft(t.actor("gm"), { templateId: t.templateId, org: await t.org() })).toMatchObject({ ok: false });
    expect(await t.send()).toMatchObject({ ok: true });
    expect(await t.version("ACTIVE")).toBeNull();
    expect((await review.listWaitingWorkflows(t.o.organizationId, t.o.user.fin))[0]).toMatchObject({ name: "Vacation", waitingOnOthers: false });
    expect((await review.listWaitingWorkflows(t.o.organizationId, t.o.user.gm))[0]).toMatchObject({ waitingOnOthers: true });
    // Nothing moves under the person checking it.
    expect(await templates.saveDraft(t.actor("gm"), { templateId: t.templateId, graph: linearGraph([stage({ key: "z" })]) })).toMatchObject({ ok: false });
    expect(await t.decide("gm", true)).toMatchObject({ ok: false });
    expect(await t.decide("sup", true)).toMatchObject({ ok: false, message: "You cannot publish workflows." });
    expect(await t.decide("fin", false)).toMatchObject({ ok: false });
    expect(await t.decide("fin", true, "", new Date(0).toISOString())).toMatchObject({ ok: false });
    expect(await t.decide("fin", false, "Two stages, please")).toMatchObject({ ok: true });
    expect(await t.version("DRAFT")).toMatchObject({ reviewNote: "Two stages, please", reviewedByUserId: t.o.user.fin });
    expect(await t.send()).toMatchObject({ ok: true });
    const seen = (await t.version("SUBMITTED"))!;
    expect(seen.reviewNote).toBeNull();
    // Two people press at once: one decision.
    const both = await Promise.all([t.decide("fin", true), t.decide("fin", true)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await t.version("ACTIVE")).toMatchObject({ submittedByUserId: t.o.user.gm, reviewedByUserId: t.o.user.fin });
  });

  it("counts whoever last changed the draft as its author too", async () => {
    const t = await ready(["gm", "fin", "adm"]);
    expect(await templates.saveDraft(t.actor("fin"), { templateId: t.templateId, graph: linearGraph([stage({ key: "a" }), stage({ key: "b" })]) })).toMatchObject({ ok: true });
    expect(await t.send("gm")).toMatchObject({ ok: true });
    expect(await t.decide("fin", true)).toMatchObject({ ok: false });
    expect(await t.decide("adm", true)).toMatchObject({ ok: true });
  });

  it("lets the author approve only when nobody else can, and records that", async () => {
    const t = await ready(["gm"]);
    await t.send();
    expect(await t.decide("gm", true)).toMatchObject({ ok: true });
    const log = await prisma.auditEvent.findFirst({ where: { organizationId: t.o.organizationId, entityType: "WorkflowTemplate", action: "APPROVE" } });
    expect(log?.description).toContain("because nobody else could");
  });

  it("can be taken back, and starts on the day that was agreed", async () => {
    const t = await ready(["gm", "fin"]);
    await t.send();
    expect(await review.takeBack(t.actor("gm"), (await t.version("SUBMITTED"))!.id)).toMatchObject({ ok: true });
    const later = new Date(Date.now() + 10 * 86_400_000);
    await t.send("gm", later);
    expect(await t.decide("fin", true)).toMatchObject({ ok: true });
    expect(await t.version("ACTIVE")).toBeNull();
    expect((await t.version("SCHEDULED"))?.effectiveFrom?.getTime()).toBe(later.getTime());
  });

  it("keeps organisations apart", async () => {
    const t = await ready(["gm", "fin"]), other = await ready(["gm", "fin"]);
    await t.send();
    const v = (await t.version("SUBMITTED"))!;
    expect(await review.decideVersion(other.actor("fin"), { versionId: v.id, approve: true, note: "", seen: v.updatedAt.toISOString(), org: await other.org(), impact: null })).toMatchObject({ ok: false });
    expect(await review.takeBack(other.actor("gm"), v.id)).toMatchObject({ ok: false });
  });

  it("shows who a new version would change", async () => {
    const t = await ready(["gm"], false);
    const two = linearGraph([stage({ key: "a" }), stage({ key: "b", selector: { kind: "RELATIONSHIP", contextCode: null, level: 2 } })]);
    expect(await impact.previewPublish(t.o.organizationId, t.templateId, two)).toMatchObject({ uses: [], covered: 0, people: 0 });
    await t.use("leave");
    expect(await templates.publishDraft(t.actor("gm"), { templateId: t.templateId, org: await t.org() })).toMatchObject({ ok: true });
    const same = await impact.previewPublish(t.o.organizationId, t.templateId, linearGraph([stage({ key: "a" })]));
    expect(same).toMatchObject({ people: 0, covered: 6 });
    const seen = await impact.previewPublish(t.o.organizationId, t.templateId, two);
    expect(seen.uses).toEqual(["All leave"]);
    expect(seen.changes.some((c) => c.employeeId === t.o.employee.ao1)).toBe(true);
  });
});
