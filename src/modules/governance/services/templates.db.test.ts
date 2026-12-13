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
});
