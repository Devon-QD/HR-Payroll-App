/** Renaming and deleting workflows against a THROW-AWAY database. */
import { beforeAll, describe, expect, it } from "vitest";

import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import type { ScopeType } from "@/src/modules/governance/lib/model";
import { day, makeDbOrg } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("workflows (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    templates = await import("./templates");
    setup = await import("./authority-setup");
  });

  async function ready(live: boolean) {
    const o = await makeDbOrg(prisma);
    const { organizationId } = o;
    const actor = { userId: o.user.gm, organizationId };
    await prisma.domainSetting.create({ data: { organizationId, settingCode: "workflow.engine", name: "Workflow engine", moduleKey: "hr", dataType: "JSON", value: { leaveMode: live ? "GOVERNANCE" : "AUTHORITATIVE" } } });
    const draft = async (name: string) => {
      const made = await templates.createTemplate(actor, { name, family: "leave", graph: linearGraph([stage({ key: "a", action: "APPROVE" })]) });
      if (!made.ok) throw new Error(made.message);
      return made.templateId;
    };
    const published = async (name: string) => {
      const id = await draft(name);
      expect(await templates.publishDraft(actor, { templateId: id, org: await loadOrgSnapshot(organizationId) })).toMatchObject({ ok: true });
      return id;
    };
    const use = async (templateId: string, contextCode: string, scopeType: ScopeType = "ORGANIZATION", scopeId: string | null = null, from = "2026-01-01") =>
      expect(await setup.setRules(actor, [{ kind: "WORKFLOW", contextCode, scopeType, scopeId, templateId, effectiveFrom: day(from), reason: "Test" }])).toMatchObject({ ok: true });
    const remove = (templateId: string, mayPublish = true) => templates.deleteTemplate(actor, { templateId, mayPublish });
    const chosen = async (who: "ao1" | "ao2") => templates.chooseWorkflow(await loadOrgSnapshot(organizationId), await templates.loadPublished(organizationId), o.employee[who], "leave.vacation", new Date());
    return { o, actor, draft, published, use, remove, chosen };
  }

  it("renames, and keeps names apart", async () => {
    const t = await ready(false);
    const a = await t.draft("First"), b = await t.draft("Second");
    const rename = (templateId: string, name: string) => templates.renameTemplate(t.actor, { templateId, name, description: " About it " });
    expect(await rename(a, "second")).toMatchObject({ ok: false });
    expect(await rename(a, "  ")).toMatchObject({ ok: false });
    expect(await rename(a, "FIRST")).toMatchObject({ ok: true });
    expect(await prisma.workflowTemplate.findUniqueOrThrow({ where: { id: a } })).toMatchObject({ name: "FIRST", description: "About it" });
    const other = await ready(false);
    expect(await templates.renameTemplate(other.actor, { templateId: b, name: "Taken over", description: null })).toMatchObject({ ok: false });
    expect(await other.remove(b)).toMatchObject({ ok: false });
  });

  it("deletes for good, ends its rules, stops a waiting version and frees the name", async () => {
    const t = await ready(false);
    const id = await t.published("Mistake");
    await t.use(id, "leave");
    await templates.saveDraft(t.actor, { templateId: id, graph: linearGraph([stage({ key: "b", action: "APPROVE" })]) });
    await templates.publishDraft(t.actor, { templateId: id, org: await loadOrgSnapshot(t.o.organizationId), effectiveFrom: new Date(Date.now() + 5 * 86_400_000) });
    expect(await t.remove(id)).toMatchObject({ ok: true });
    expect(await t.remove(id)).toMatchObject({ ok: false });
    expect(await t.chosen("ao1")).toMatchObject({ status: "NONE" });
    expect(await prisma.governanceRule.count({ where: { templateId: id, endedAt: null } })).toBe(0);
    expect(await prisma.approvalPolicyVersion.count({ where: { processKey: `template:${id}`, status: { in: ["DRAFT", "SCHEDULED"] } } })).toBe(0);
    // What was published stays on record for the requests that used it.
    expect(await prisma.workflowDefinition.count({ where: { sourceKey: id } })).toBe(1);
    expect(await templates.saveDraft(t.actor, { templateId: id, graph: linearGraph([]) })).toMatchObject({ ok: false });
    expect(await t.draft("Mistake")).not.toBe(id);
  });

  it("leaves nobody without a workflow once leave runs on them", async () => {
    const t = await ready(true);
    const everyone = await t.published("Everyone"), one = await t.published("Just Ana"), unused = await t.published("Unused"), notice = await t.published("Notices");
    await t.use(everyone, "leave");
    await t.use(one, "leave", "EMPLOYEE", t.o.employee.ao1);
    await t.use(notice, "leave.notice");
    expect(await t.remove(everyone)).toMatchObject({ ok: false, message: expect.stringContaining("5 people would have no workflow") });
    expect(await t.chosen("ao2")).toMatchObject({ status: "FOUND", templateId: everyone });
    for (const id of [one, unused, notice]) expect(await t.remove(id)).toMatchObject({ ok: true });
    expect(await t.chosen("ao1")).toMatchObject({ status: "FOUND", templateId: everyone });
    const next = await t.published("Replacement");
    await t.use(next, "leave", "ORGANIZATION", null, "2026-06-01");
    expect(await t.remove(everyone)).toMatchObject({ ok: true });
    expect(await t.chosen("ao2")).toMatchObject({ status: "FOUND", templateId: next });
  });

  it("lets someone who cannot publish delete only a draft nobody uses", async () => {
    const t = await ready(false);
    expect(await t.remove(await t.draft("Draft"), false)).toMatchObject({ ok: true });
    const live = await t.published("Published");
    expect(await t.remove(live, false)).toMatchObject({ ok: false });
  });

  it("archives and brings back, without moving anyone by surprise", async () => {
    const t = await ready(true);
    const all = await t.published("For all"), own = await t.published("For vacation");
    await t.use(all, "leave"); await t.use(own, "leave.vacation");
    const archive = (templateId: string, mayPublish = true) => templates.archiveTemplate(t.actor, { templateId, mayPublish });
    expect(await archive(own, false)).toMatchObject({ ok: false });
    expect(await archive(own)).toMatchObject({ ok: true });
    expect(await archive(own)).toMatchObject({ ok: false });
    expect(await t.chosen("ao1")).toMatchObject({ templateId: all });
    // Everyone needs the last one.
    expect(await archive(all)).toMatchObject({ ok: false, message: expect.stringContaining("Not archived.") });
    expect(await prisma.workflowTemplate.findUniqueOrThrow({ where: { id: own } })).toMatchObject({ isActive: true, archivedByUserId: t.actor.userId, name: "For vacation" });

    const graph = linearGraph([stage({ key: "a", action: "APPROVE" })]);
    const org = await loadOrgSnapshot(t.actor.organizationId);
    expect(await templates.saveDraft(t.actor, { templateId: own, graph })).toMatchObject({ ok: false });
    expect(await templates.publishDraft(t.actor, { templateId: own, org })).toMatchObject({ ok: false });
    expect(await setup.setRules(t.actor, [{ kind: "WORKFLOW", contextCode: "leave.sick", scopeType: "ORGANIZATION", scopeId: null, templateId: own, effectiveFrom: day("2026-01-01"), reason: "Test" }])).toMatchObject({ ok: false });

    expect(await templates.restoreTemplate(t.actor, own)).toMatchObject({ ok: true });
    expect(await t.chosen("ao1")).toMatchObject({ templateId: all });
    await t.use(own, "leave.vacation");
    expect(await t.chosen("ao1")).toMatchObject({ templateId: own });
    const other = await ready(false);
    expect(await templates.archiveTemplate(other.actor, { templateId: own, mayPublish: true })).toMatchObject({ ok: false });
    expect(await templates.restoreTemplate(other.actor, own)).toMatchObject({ ok: false });
  });

  it("keeps a draft while archived, and does not archive over a version that is waiting", async () => {
    const t = await ready(false);
    const id = await t.draft("Unfinished");
    const versions = () => prisma.approvalPolicyVersion.findMany({ where: { processKey: templates.templateKey(id) }, select: { status: true } });
    expect(await templates.archiveTemplate(t.actor, { templateId: id, mayPublish: false })).toMatchObject({ ok: true });
    expect(await versions()).toEqual([{ status: "DRAFT" }]);
    await templates.restoreTemplate(t.actor, id);
    expect(await templates.publishDraft(t.actor, { templateId: id, org: await loadOrgSnapshot(t.actor.organizationId), effectiveFrom: new Date(Date.now() + 9 * 86_400_000) })).toMatchObject({ ok: true });
    expect(await templates.archiveTemplate(t.actor, { templateId: id, mayPublish: true })).toMatchObject({ ok: false, message: expect.stringContaining("scheduled") });
    expect(await versions()).toEqual([{ status: "SCHEDULED" }]);
  });

  it("copies the stages into a new draft that nobody uses", async () => {
    const t = await ready(true);
    const id = await t.published("Original");
    await t.use(id, "leave");
    const first = await templates.duplicateTemplate(t.actor, id), second = await templates.duplicateTemplate(t.actor, id);
    if (!first.ok || !second.ok) throw new Error("not copied");
    const rows = await prisma.workflowTemplate.findMany({ where: { id: { in: [first.templateId, second.templateId] } }, orderBy: { name: "asc" }, include: { rules: true } });
    expect(rows.map((r) => [r.name, r.definitionId, r.rules.length])).toEqual([["Copy of Original", null, 0], ["Copy of Original (2)", null, 0]]);
    const config = async (templateId: string) => (await prisma.approvalPolicyVersion.findFirstOrThrow({ where: { processKey: templates.templateKey(templateId) } })).config;
    expect(await config(first.templateId)).toEqual(await config(id));
    expect(await t.chosen("ao1")).toMatchObject({ templateId: id });
    const other = await ready(false);
    expect(await templates.duplicateTemplate(other.actor, id)).toMatchObject({ ok: false });
  });

  it("files a workflow without changing how its requests are handled", async () => {
    const t = await ready(false);
    const id = await t.draft("Filed");
    expect(await templates.renameTemplate(t.actor, { templateId: id, name: "Filed", description: null, family: "appraisal" })).toMatchObject({ ok: true });
    await templates.publishDraft(t.actor, { templateId: id, org: await loadOrgSnapshot(t.actor.organizationId) });
    expect(await prisma.workflowTemplate.findUniqueOrThrow({ where: { id } })).toMatchObject({ family: "appraisal" });
    expect(await prisma.workflowDefinition.findFirstOrThrow({ where: { sourceKey: id } })).toMatchObject({ workflowKey: "leave" });
    // Left out: it stays where it is.
    await templates.renameTemplate(t.actor, { templateId: id, name: "Filed", description: null });
    expect(await prisma.workflowTemplate.findUniqueOrThrow({ where: { id } })).toMatchObject({ family: "appraisal" });
  });
});
