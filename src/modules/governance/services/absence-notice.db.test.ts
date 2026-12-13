/** Absence notices against a THROW-AWAY database. */
import { beforeAll, describe, expect, it } from "vitest";

import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import type { StageAction } from "@/src/modules/governance/lib/model";
import { day, makeDbOrg, type Who } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("absence notices (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let notices: typeof import("./absence-notice");
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./engine");
    notices = await import("./absence-notice");
    templates = await import("./templates");
    setup = await import("./authority-setup");
  });

  const TODAY = "2026-12-14", NOW = new Date(`${TODAY}T12:00:00.000Z`);
  async function ready(options: { rule?: boolean; live?: boolean; action?: StageAction } = {}) {
    const o = await makeDbOrg(prisma);
    const actor = (who: Who) => ({ userId: o.user[who], organizationId: o.organizationId });
    const add = async (name: string, contextCode: string, action: StageAction) => {
      const made = await templates.createTemplate(actor("gm"), { name, family: "leave", graph: linearGraph([stage({ key: "a", action })]) });
      if (!made.ok) throw new Error(made.message);
      expect(await templates.publishDraft(actor("gm"), { templateId: made.templateId, org: await loadOrgSnapshot(o.organizationId) })).toMatchObject({ ok: true });
      expect(await setup.setRules(actor("gm"), [{ kind: "WORKFLOW", contextCode, scopeType: "ORGANIZATION", scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01"), reason: "Test" }])).toMatchObject({ ok: true });
    };
    await add("All leave", "leave", "APPROVE");
    if (options.rule !== false) await add("Notice", "leave.notice", options.action ?? "ACKNOWLEDGE");
    await prisma.domainSetting.create({ data: { organizationId: o.organizationId, settingCode: "workflow.engine", name: "Workflow engine", moduleKey: "hr", dataType: "JSON", value: { leaveMode: options.live === false ? "AUTHORITATIVE" : "GOVERNANCE" } } });
    const report = (from = TODAY, to: string | null = null, who: Who = "ao1", by: Who = who, kind = "SICK") => notices.reportAbsence(actor(by), { employeeId: o.employee[who], kind, from: day(from), to: to ? day(to) : null, note: "Back soon", now: NOW, today: TODAY });
    const sign = async (id: string, who: Who, decision: "COMPLETE" | "RETURN" = "COMPLETE") => {
      const task = await prisma.workflowTask.findFirstOrThrow({ where: { instance: { subjectId: id } } });
      return engine.decideTask({ taskId: task.id, organizationId: o.organizationId, actorUserId: o.user[who], decision, comment: decision === "RETURN" ? "Wrong day" : null, now: NOW });
    };
    const status = async (id: string) => (await prisma.absenceNotice.findUniqueOrThrow({ where: { id } })).status;
    return { o, actor, report, sign, status };
  }
  const idOf = (r: unknown) => (r as { noticeId: string }).noticeId;

  it("goes to the officer on its own workflow, and uses no leave", async () => {
    const t = await ready();
    const sent = await t.report();
    expect(sent).toMatchObject({ ok: true });
    expect(await t.status(idOf(sent))).toBe("PENDING");
    expect(await prisma.workflowInstance.findFirst({ where: { subjectId: idOf(sent) } })).toMatchObject({ engineVersion: 2, subjectType: "AbsenceNotice" });
    expect(await t.sign(idOf(sent), "ao1")).toMatchObject({ ok: false });
    expect(await t.sign(idOf(sent), "ao2")).toMatchObject({ ok: false });
    expect(await t.sign(idOf(sent), "sup")).toMatchObject({ ok: true, outcome: "ACKNOWLEDGED" });
    expect(await t.status(idOf(sent))).toBe("RECEIVED");
    expect(await prisma.leaveRequest.count({ where: { organizationId: t.o.organizationId } })).toBe(0);
    expect(await prisma.employeeLeaveBalance.count({ where: { employeeId: t.o.employee.ao1 } })).toBe(0);
  });

  it("tells the employee it is not leave, and keeps the reason out of every message", async () => {
    const t = await ready();
    const sent = await t.report();
    await t.sign(idOf(sent), "sup");
    const box = JSON.stringify(await prisma.governanceOutbox.findMany({ where: { organizationId: t.o.organizationId } }));
    expect(box).toContain("not a leave application");
    expect(box).not.toMatch(/Sick|SICK|Back soon/);
  });

  it("is off until someone gives it a workflow and leave has been switched", async () => {
    const none = await ready({ rule: false });
    expect(await notices.noticesOn(none.o.organizationId, NOW)).toBe(false);
    expect(await none.report()).toMatchObject({ ok: false, message: expect.stringContaining("not in use") });
    const early = await ready({ live: false });
    expect(await notices.noticesOn(early.o.organizationId, NOW)).toBe(false);
    expect(await early.report()).toMatchObject({ ok: false });
    expect(await notices.noticesOn((await ready()).o.organizationId, NOW)).toBe(true);
  });

  it("refuses the same absence twice, even when sent together", async () => {
    const t = await ready();
    const both = await Promise.all([t.report(TODAY, "2026-12-16"), t.report(TODAY, "2026-12-16")]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await t.report("2026-12-15")).toMatchObject({ ok: false, message: expect.stringContaining("already reported") });
    expect(await t.report("2026-12-17")).toMatchObject({ ok: true });
  });

  it("refuses days already covered by leave, odd dates and people elsewhere", async () => {
    const t = await ready(), other = await ready();
    await t.o.leave("ao1", { from: "2026-12-14", to: "2026-12-18", status: "APPROVED" });
    expect(await t.report()).toMatchObject({ ok: false, message: expect.stringContaining("already covers") });
    expect(await t.report("2026-11-01", null, "ao2")).toMatchObject({ ok: false });
    expect(await t.report("2027-02-01", null, "ao2")).toMatchObject({ ok: false });
    expect(await t.report(TODAY, "2026-12-13", "ao2")).toMatchObject({ ok: false });
    expect(await t.report(TODAY, null, "ao2", "ao2", "FLU")).toMatchObject({ ok: false });
    expect(await notices.reportAbsence(t.actor("adm"), { employeeId: other.o.employee.ao1, kind: "SICK", from: day(TODAY), to: null, note: null, now: NOW, today: TODAY })).toMatchObject({ ok: false });
    expect(await notices.withdrawNotice(t.actor("adm"), idOf(await other.report()))).toMatchObject({ ok: false });
  });

  it("can be withdrawn or sent back, then sent again", async () => {
    const t = await ready();
    const first = await t.report();
    expect(await notices.withdrawNotice(t.actor("ao1"), idOf(first))).toMatchObject({ ok: true });
    expect(await t.status(idOf(first))).toBe("CANCELLED");
    expect(await t.sign(idOf(first), "sup")).toMatchObject({ ok: false });
    expect(await notices.withdrawNotice(t.actor("ao1"), idOf(first))).toMatchObject({ ok: false });
    const second = await t.report();
    expect(await t.sign(idOf(second), "sup", "RETURN")).toMatchObject({ ok: true });
    expect(await t.status(idOf(second))).toBe("RETURNED");
    expect(await t.report()).toMatchObject({ ok: true });
  });

  it("finishes at once when the workflow only tells people", async () => {
    const t = await ready({ action: "NOTIFY" });
    const sent = await t.report();
    expect(sent).toMatchObject({ ok: true });
    expect(await t.status(idOf(sent))).toBe("RECEIVED");
  });
});
