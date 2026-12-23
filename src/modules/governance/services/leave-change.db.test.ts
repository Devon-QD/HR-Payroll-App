/** Changes to approved leave, and the switch, against a THROW-AWAY database. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { day, makeDbOrg, NOW, type Who } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("changing approved leave (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let change: typeof import("./leave-change");
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  let activation: typeof import("./activation");
  // The fixture's leave (21–23 Dec 2026) and balances (2026) are fixed dates:
  // the clock stays on the fixture's day, so the leave is always still ahead.
  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: NOW }); });
  afterAll(() => { vi.useRealTimers(); });
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./engine");
    change = await import("./leave-change");
    templates = await import("./templates");
    setup = await import("./authority-setup");
    activation = await import("./activation");
  });

  /** ao1 holds three approved days, and leave runs on governance workflows. */
  async function approved(ownWorkflow: "leave.change" | "leave.cancellation" | "leave.return" | null = null) {
    const o = await makeDbOrg(prisma);
    const actor = (who: Who) => ({ userId: o.user[who], organizationId: o.organizationId });
    const workflow = async (name: string, contextCode: string, level: number) => {
      const made = await templates.createTemplate(actor("gm"), { name, family: "leave", graph: linearGraph([stage({ key: "a", selector: { kind: "RELATIONSHIP", contextCode: null, level } })]) });
      if (!made.ok) throw new Error(made.message);
      expect(await templates.publishDraft(actor("gm"), { templateId: made.templateId, org: await loadOrgSnapshot(o.organizationId) })).toMatchObject({ ok: true });
      expect(await setup.setRules(actor("gm"), [{ kind: "WORKFLOW", contextCode, scopeType: "ORGANIZATION", scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01"), reason: "Test" }])).toMatchObject({ ok: true });
    };
    await workflow("Vacation", "leave.vacation", 1);
    if (ownWorkflow) await workflow("Changes", ownWorkflow, 2);
    await prisma.domainSetting.create({ data: { organizationId: o.organizationId, settingCode: "workflow.engine", name: "Workflow engine", moduleKey: "hr", dataType: "JSON", value: { leaveMode: "GOVERNANCE" } } });
    const request = await o.leave("ao1", { from: "2026-12-21", to: "2026-12-23", days: 3 });
    const definition = await o.publish([stage({ key: "a" })]);
    await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: request.id, definitionId: definition.id, startedByUserId: o.user.ao1 }));
    const sign = async (subjectId: string, who: Who, decision: "COMPLETE" | "REJECT" = "COMPLETE") => {
      const task = await prisma.workflowTask.findFirstOrThrow({ where: { status: "PENDING", instance: { subjectId } } });
      return engine.decideTask({ taskId: task.id, organizationId: o.organizationId, actorUserId: o.user[who], decision, comment: decision === "REJECT" ? "Too busy" : null });
    };
    expect(await sign(request.id, "sup")).toMatchObject({ ok: true, outcome: "APPROVED" });
    expect(await o.balance("ao1")).toEqual({ reserved: 0, taken: 3, available: 17 });
    const ask = async (kind: "DATES" | "CANCEL" | "RETURN", from?: string, to?: string) => {
      const w = await change.changeWorkflow({ organizationId: o.organizationId, employeeId: o.employee.ao1, category: "VACATION", kind });
      if (!w) return null;
      return change.askForLeaveChange(actor("ao1"), { leaveRequestId: request.id, kind, workflow: w, from: from ? day(from) : null, to: to ? day(to) : null, reason: "Plans changed" });
    };
    const now = () => prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id }, include: { days: true, changes: true } });
    return { o, actor, request, sign, ask, now };
  }
  const idOf = (r: unknown) => (r as { changeId: string }).changeId;

  it("extends leave only once it is agreed, and moves the balance by the difference", async () => {
    const t = await approved();
    const asked = await t.ask("DATES", "2026-12-21", "2026-12-24");
    expect(asked).toMatchObject({ ok: true });
    expect(await t.ask("DATES", "2026-12-21", "2026-12-28")).toMatchObject({ ok: false, message: expect.stringContaining("already waiting") });
    expect(await t.now()).toMatchObject({ status: "APPROVED", endDate: day("2026-12-23") });
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 3, available: 17 });
    expect(await t.sign(idOf(asked), "ao1")).toMatchObject({ ok: false });
    expect(await t.sign(idOf(asked), "sup")).toMatchObject({ ok: true, outcome: "APPROVED" });
    const after = await t.now();
    expect(after).toMatchObject({ status: "APPROVED", endDate: day("2026-12-24") });
    expect(after.days).toHaveLength(4);
    expect(after.changes[0]).toMatchObject({ status: "APPLIED", before: { quantity: "3" } });
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 4, available: 16 });
    // The first approval is untouched.
    expect(await prisma.workflowInstance.findFirstOrThrow({ where: { subjectId: t.request.id } })).toMatchObject({ outcome: "APPROVED" });
  });

  it("leaves everything alone when a change is refused, and uses the change's own officer", async () => {
    const t = await approved("leave.change");
    const asked = await t.ask("DATES", "2026-12-22", "2026-12-23");
    expect(await t.sign(idOf(asked), "sup", "REJECT")).toMatchObject({ ok: false });
    expect(await t.sign(idOf(asked), "fin", "REJECT")).toMatchObject({ ok: true });
    expect(await t.now()).toMatchObject({ status: "APPROVED", startDate: day("2026-12-21"), changes: [{ status: "REJECTED" }] });
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 3, available: 17 });
  });

  it("refuses more days than are left, overlaps and the same dates", async () => {
    const t = await approved();
    expect(await t.ask("DATES", "2026-12-21", "2026-12-23")).toMatchObject({ ok: false });
    await prisma.employeeLeaveBalance.updateMany({ where: { employeeId: t.o.employee.ao1 }, data: { availableBalance: 0 } });
    expect(await t.ask("DATES", "2026-12-21", "2026-12-24")).toMatchObject({ ok: false, message: expect.stringContaining("3 days") });
    expect(await t.ask("DATES", "2026-12-21", "2026-12-22")).toMatchObject({ ok: true });
  });

  it("never extends leave onto a day the person already has other leave on", async () => {
    const t = await approved();
    const other = await t.o.leave("ao1", { from: "2026-12-28", to: "2026-12-30", days: 3 });
    expect(await t.ask("DATES", "2026-12-21", "2026-12-28")).toMatchObject({ ok: false, message: `You already have Vacation on these days: ${other.requestNumber}, from 28 Dec 2026 to 30 Dec 2026 (Pending Approval). Leave can't be recorded twice for the same day. Choose other dates, or change or cancel ${other.requestNumber} first.` });
    // Up to the day before is fine.
    expect(await t.ask("DATES", "2026-12-21", "2026-12-24")).toMatchObject({ ok: true });
  });

  it("refuses to agree a change when the days were booked after it was asked for", async () => {
    const t = await approved();
    const asked = await t.ask("DATES", "2026-12-21", "2026-12-28");
    expect(asked).toMatchObject({ ok: true });
    const other = await t.o.leave("ao1", { from: "2026-12-28", to: "2026-12-28", days: 1, status: "APPROVED" });
    expect(await t.sign(idOf(asked), "sup")).toMatchObject({ ok: false, message: expect.stringContaining(`Ana One already has Vacation on these days: ${other.requestNumber}, on 28 Dec 2026 (Approved)`) });
    expect(await t.now()).toMatchObject({ status: "APPROVED", endDate: day("2026-12-23") });
    // Once that leave is cancelled, the change can be agreed.
    await prisma.leaveRequest.update({ where: { id: other.id }, data: { status: "CANCELLED" } });
    expect(await t.sign(idOf(asked), "sup")).toMatchObject({ ok: true, outcome: "APPROVED" });
    expect(await t.now()).toMatchObject({ endDate: day("2026-12-28") });
  });

  it("cancels through a workflow only where one was set, and gives the days back", async () => {
    expect(await (await approved()).ask("CANCEL")).toBeNull();
    const t = await approved("leave.cancellation");
    const asked = await t.ask("CANCEL");
    expect(await t.now()).toMatchObject({ status: "APPROVED" });
    expect(await t.sign(idOf(asked), "fin")).toMatchObject({ ok: true });
    expect(await t.now()).toMatchObject({ status: "CANCELLED" });
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 0, available: 20 });
  });

  it("confirms a return through its workflow", async () => {
    const t = await approved("leave.return");
    const asked = await t.ask("RETURN");
    expect((await t.now()).returnConfirmedAt).toBeNull();
    expect(await t.sign(idOf(asked), "fin")).toMatchObject({ ok: true });
    expect(await t.now()).toMatchObject({ status: "APPROVED", returnConfirmedAt: expect.any(Date) });
  });

  it("withdraws a waiting change, and refuses one whose leave changed meanwhile", async () => {
    const t = await approved();
    const first = await t.ask("DATES", "2026-12-21", "2026-12-24");
    expect(await prisma.$transaction((tx) => change.withdrawPendingChange(tx, t.request.id, t.o.user.ao1, null))).toBe(true);
    expect(await prisma.leaveChangeRequest.findUniqueOrThrow({ where: { id: idOf(first) } })).toMatchObject({ status: "CANCELLED" });
    const second = await t.ask("DATES", "2026-12-21", "2026-12-24");
    await prisma.leaveRequest.update({ where: { id: t.request.id }, data: { status: "CANCELLED" } });
    expect(await t.sign(idOf(second), "sup")).toMatchObject({ ok: false, message: expect.stringContaining("has changed") });
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 3, available: 17 });
  });

  it("prepares today's routes once, matches them, and switches both ways", async () => {
    const o = await makeDbOrg(prisma);
    const gm = { userId: o.user.gm, organizationId: o.organizationId };
    const on = { to: "GOVERNANCE" as const, acceptDifferences: false, reason: "Trial run" };
    expect(await activation.switchEngine(gm, on)).toMatchObject({ ok: false });
    expect(await activation.prepareFromToday(gm)).toMatchObject({ ok: true });
    expect(await activation.prepareFromToday(gm)).toMatchObject({ ok: false });
    // The only leave manager cannot sign their own leave: no switch until
    // somebody else can.
    const before = await activation.compareWithToday(o.organizationId);
    expect(before.counts).toMatchObject({ SAME: 20, BLOCKED: 4, DIFFERENT: 0 });
    expect(new Set(before.rows.map((r) => r.employeeId))).toEqual(new Set([o.employee.adm]));
    expect(await activation.switchEngine(gm, { ...on, acceptDifferences: true })).toMatchObject({ ok: false, message: expect.stringContaining("nobody who can sign") });
    const role = await prisma.userRole.findFirstOrThrow({ where: { userId: o.user.adm } });
    await prisma.userRole.create({ data: { userId: o.user.gm, roleId: role.roleId } });
    expect((await activation.compareWithToday(o.organizationId)).counts).toMatchObject({ SAME: 24, BLOCKED: 0, DIFFERENT: 0 });
    expect(await activation.switchEngine(gm, { ...on, to: "AUTHORITATIVE" })).toMatchObject({ ok: false });
    expect(await activation.switchEngine(gm, on)).toMatchObject({ ok: true });
    expect(await activation.switchEngine(gm, on)).toMatchObject({ ok: false });
    expect(await activation.switchEngine(gm, { ...on, to: "AUTHORITATIVE" })).toMatchObject({ ok: true });
  });

  it("will not let a position go while governance uses it", async () => {
    const t = await approved();
    const { countPositionLinks } = await import("@/src/modules/governance/data/position-links");
    expect(await countPositionLinks(t.o.organizationId, t.o.seat.sup)).toBeGreaterThan(0);
    expect(await countPositionLinks(t.o.organizationId, t.o.seat.adm)).toBe(0);
  });
});
