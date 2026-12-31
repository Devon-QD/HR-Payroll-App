/** Who is told, how often, and by which channel, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { stage } from "@/src/modules/governance/lib/fixture";
import { parseNoticeSettings, type NoticeSettings } from "@/src/modules/governance/lib/notices";
import { makeDbOrg, NOW, type Who } from "./db-fixture";

const sent = vi.hoisted(() => ({ all: [] as { title: string; message: string; actionUrl?: string | null; recipients: { userId: string; sendEmail?: boolean }[] }[] }));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async (n: (typeof sent.all)[number]) => { sent.all.push(n); } }));

describe.skipIf(!process.env.HR_TEST_DATABASE_URL)("workflow notices (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let upkeep: typeof import("./upkeep");
  let outbox: typeof import("./outbox");
  let notices: typeof import("./notices");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    [engine, upkeep, outbox, notices] = await Promise.all([import("./engine"), import("./upkeep"), import("./outbox"), import("./notices")]);
  });
  const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);

  async function ready(over: Parameters<typeof stage>[0] = { key: "a" }) {
    const o = await makeDbOrg(prisma);
    const definition = await o.publish([stage(over)]);
    const start = async (who: Who, from?: string, to?: string) => {
      const leave = await o.leave(who, { from, to });
      await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: leave.id, definitionId: definition.id, startedByUserId: o.user[who], now: NOW }));
      return leave.id;
    };
    const deliver = async () => { sent.all.length = 0; await outbox.deliverOutbox({ organizationId: o.organizationId, now: new Date(Date.now() + 60_000) }); return [...sent.all]; };
    const choose = (s: Partial<NoticeSettings>) => prisma.$transaction((tx) => notices.saveNoticeSettings(tx, o.organizationId, { ...parseNoticeSettings(null), ...s }));
    const prefer = (who: Who, preferences: object) => prisma.userNotificationPreference.create({ data: { userId: o.user[who], preferences } });
    const mail = (who: Who) => prisma.emailDelivery.count({ where: { recipientUserId: o.user[who] } });
    const topics = (topic: string) => prisma.governanceOutbox.count({ where: { organizationId: o.organizationId, topic } });
    return { o, start, deliver, choose, prefer, mail, topics };
  }

  it("several reminders for one officer go out as one, and stop at the limit", async () => {
    const t = await ready({ key: "a", reminderAfterHours: 24 });
    // The Finance Manager is above both the supervisor and the second officer.
    await t.start("sup"); await t.start("ao2");
    await t.deliver();
    await t.choose({ maxReminders: 1 });
    await upkeep.remindOfficers(later(25));
    const [one, ...rest] = await t.deliver();
    expect(rest).toEqual([]);
    expect(one).toMatchObject({ title: "2 requests are still waiting for you", actionUrl: "/inbox", recipients: [{ userId: t.o.user.fin }] });
    expect(one!.message).toContain("Sam Uddin");
    expect(one!.message).toContain("Ben Two");
    await upkeep.remindOfficers(later(60));
    expect(await t.deliver()).toEqual([]);
  }, 60_000);

  it("tells the employee and HR when it is approved, but not whoever approved it", async () => {
    const t = await ready({ key: "a" });
    const id = await t.start("ao1");
    await t.deliver();
    const decide = async (subjectId: string, who: Who, decision: "COMPLETE" | "REJECT") => {
      const task = await prisma.workflowTask.findFirstOrThrow({ where: { status: "PENDING", instance: { subjectId } }, include: { instance: true } });
      return engine.decideTask({ taskId: task.id, organizationId: t.o.organizationId, actorUserId: t.o.user[who], decision, comment: "Seen.", expectedRevision: task.instance.revision } as Parameters<typeof engine.decideTask>[0]);
    };
    // A decision delivers its own notices.
    sent.all.length = 0;
    expect(await decide(id, "sup", "COMPLETE")).toMatchObject({ ok: true, outcome: "APPROVED" });
    const told = [...sent.all];
    expect(told.map((m) => m.recipients.map((r) => r.userId))).toEqual(expect.arrayContaining([[t.o.user.ao1], [t.o.user.adm]]));
    expect(told).toHaveLength(2);
    expect(told.find((m) => m.recipients[0]!.userId === t.o.user.adm)).toMatchObject({ title: expect.stringContaining("Approved"), message: expect.stringContaining("Ana One") });
    // A refusal is the employee's own news.
    const second = await t.start("ao2");
    await t.deliver();
    sent.all.length = 0;
    await decide(second, "fin", "REJECT");
    expect(sent.all.map((m) => m.recipients.map((r) => r.userId))).toEqual([[t.o.user.ao2]]);
  }, 60_000);

  it("tells everyone who heard of an approval when it is cancelled, once each", async () => {
    const t = await ready({ key: "a" });
    const decide = async (subjectId: string, who: Who, decision: "COMPLETE" | "REJECT") => {
      const task = await prisma.workflowTask.findFirstOrThrow({ where: { status: "PENDING", instance: { subjectId } }, include: { instance: true } });
      return engine.decideTask({ taskId: task.id, organizationId: t.o.organizationId, actorUserId: t.o.user[who], decision, comment: "Seen.", expectedRevision: task.instance.revision } as Parameters<typeof engine.decideTask>[0]);
    };
    const cancel = async (subjectId: string, who: Who) => {
      await t.deliver();
      await prisma.$transaction((tx) => engine.cancelWorkflow(tx, { subjectType: "LeaveRequest", subjectId, actorUserId: t.o.user[who], comment: "Plans changed" }));
      return (await t.deliver()).map((m) => ({ title: m.title.split(":")[0], to: m.recipients.map((r) => r.userId).sort() }));
    };
    const both = [t.o.user.sup, t.o.user.adm].sort();

    // Approved, then cancelled by the employee: the supervisor and HR, in one notice.
    const approved = await t.start("ao1");
    expect(await decide(approved, "sup", "COMPLETE")).toMatchObject({ outcome: "APPROVED" });
    const told = await cancel(approved, "ao1");
    expect(told.filter((m) => m.title === "Cancelled")).toEqual([{ title: "Cancelled", to: both }]);

    // Cancelled by HR: not told of their own action.
    const byHr = await t.start("ao1", "2027-02-01", "2027-02-03");
    expect(await decide(byHr, "sup", "COMPLETE")).toMatchObject({ outcome: "APPROVED" });
    expect((await cancel(byHr, "adm")).filter((m) => m.title === "Cancelled")).toEqual([{ title: "Cancelled", to: [t.o.user.sup] }]);

    // Withdrawn before a decision, or never approved: HR heard nothing, so hears nothing now.
    const open = await t.start("ao1", "2027-03-01", "2027-03-03");
    expect((await cancel(open, "ao1")).filter((m) => m.title === "Withdrawn")).toEqual([{ title: "Withdrawn", to: [t.o.user.sup] }]);
    const refused = await t.start("ao1", "2027-04-05", "2027-04-07");
    await decide(refused, "sup", "REJECT");
    expect((await cancel(refused, "ao1")).flatMap((m) => m.to)).not.toContain(t.o.user.adm);
  }, 60_000);

  it("moves on when the supervisor does not acknowledge in time and the approver is next", async () => {
    const o = await makeDbOrg(prisma);
    const definition = await o.publish([stage({ key: "ack", action: "ACKNOWLEDGE", escalateAfterHours: 24 }), stage({ key: "ok", selector: { kind: "POSITION", positionId: o.seat.gm } })]);
    const leave = await o.leave("ao2");
    await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: leave.id, definitionId: definition.id, startedByUserId: o.user.ao2, now: NOW }));
    await engine.recheckOpenWorkflows({ organizationId: o.organizationId, now: later(25) });
    const tasks = await prisma.workflowTask.findMany({ where: { instance: { subjectId: leave.id } }, orderBy: { sequence: "asc" }, select: { stageKey: true, status: true, assigneeUserId: true } });
    expect(tasks).toEqual([{ stageKey: "ack", status: "CANCELLED", assigneeUserId: o.user.fin }, { stageKey: "ack", status: "SKIPPED", assigneeUserId: null }, { stageKey: "ok", status: "PENDING", assigneeUserId: o.user.gm }]);
  }, 60_000);

  it("warns once before a deadline, however often the check runs", async () => {
    const t = await ready({ key: "a", escalateAfterHours: 72 });
    await t.start("ao1");
    await t.deliver();
    await upkeep.remindOfficers(later(40));
    expect(await t.topics("TASK_DUE")).toBe(0);
    await Promise.all([upkeep.remindOfficers(later(50)), upkeep.remindOfficers(later(50))]);
    await upkeep.remindOfficers(later(66));
    const told = await t.deliver();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ title: expect.stringContaining("Due soon"), recipients: [{ userId: t.o.user.sup }] });
  }, 60_000);

  it("the organisation and the person can both switch a notice off, but never new work", async () => {
    const t = await ready({ key: "a", reminderAfterHours: 24 });
    await t.prefer("sup", { leave: { inApp: false, email: false } });
    await t.start("ao1");
    const [assigned] = await t.deliver();
    expect(assigned).toMatchObject({ recipients: [{ userId: t.o.user.sup, sendEmail: false }] });
    await upkeep.remindOfficers(later(25));
    expect(await t.deliver()).toEqual([]);
    expect(await t.mail("sup")).toBe(0);
  }, 60_000);

  it("someone who wants only the email gets one email", async () => {
    const t = await ready({ key: "a", reminderAfterHours: 24 });
    await t.prefer("sup", { leave: { inApp: false, email: true } });
    await t.start("ao1");
    await t.deliver();
    await upkeep.remindOfficers(later(25));
    expect(await t.deliver()).toEqual([]);
    expect(await t.mail("sup")).toBe(1);
    // A delivery tried again does not write twice.
    await prisma.governanceOutbox.updateMany({ where: { organizationId: t.o.organizationId, topic: "TASK_REMINDER" }, data: { deliveredAt: null, nextAttemptAt: NOW } });
    await t.deliver();
    expect(await t.mail("sup")).toBe(1);
  }, 60_000);

  it("an officer hears that a late request has moved on", async () => {
    const t = await ready({ key: "a", escalateAfterHours: 24 });
    await t.start("ao1");
    await t.deliver();
    await engine.recheckOpenWorkflows({ organizationId: t.o.organizationId, now: later(25) });
    // Checking the open requests delivers its own notices.
    const told = [...sent.all, ...(await t.deliver())];
    expect(told.find((n) => n.title.startsWith("No longer with you"))).toMatchObject({ recipients: [{ userId: t.o.user.sup }] });
  }, 60_000);

  it("signing authority is announced the day it starts and before it ends, once each", async () => {
    const t = await ready();
    const day = (n: number) => new Date(Date.UTC(2026, 11, 14 + n));
    const row = await prisma.workflowDelegation.create({ data: { organizationId: t.o.organizationId, kind: "DELEGATION", reference: `TAC-${t.o.code}`, fromUserId: t.o.user.fin, toUserId: t.o.user.adm, actions: ["APPROVE"], requestTypes: ["leave"], startsOn: day(0), endsOn: day(10), createdByUserId: t.o.user.gm, createdAt: day(-3) } });
    const about = () => prisma.governanceOutbox.findMany({ where: { organizationId: t.o.organizationId, topic: "COVERAGE_CHANGED" }, select: { eventKey: true } });
    await upkeep.tellAboutCover(NOW); await upkeep.tellAboutCover(NOW);
    expect(await about()).toHaveLength(1);
    await upkeep.tellAboutCover(new Date(NOW.getTime() + 5 * 86_400_000));
    expect(await about()).toHaveLength(1);
    await upkeep.tellAboutCover(new Date(NOW.getTime() + 8 * 86_400_000));
    expect((await about()).map((r) => r.eventKey).sort()).toEqual([expect.stringContaining(`cover:${row.id}:ends`), expect.stringContaining(`cover:${row.id}:starts`)]);
  }, 60_000);
});
