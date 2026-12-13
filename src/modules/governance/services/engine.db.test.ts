/**
 * Execution engine against a real database. Skipped unless
 * HR_TEST_DATABASE_URL points at a THROW-AWAY migrated database.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { stage } from "@/src/modules/governance/lib/fixture";
import type { Stage } from "@/src/modules/governance/lib/model";
import { day, makeDbOrg, NOW, type Who } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("governance engine (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let outbox: typeof import("./outbox");
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./engine");
    outbox = await import("./outbox");
  });

  async function begin(stages: Stage[], who: Who = "ao1", prepare?: (o: Awaited<ReturnType<typeof makeDbOrg>>) => Promise<unknown>) {
    const o = await makeDbOrg(prisma);
    await prepare?.(o);
    const request = await o.leave(who);
    const definition = await o.publish(stages);
    const start = () => prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: request.id, definitionId: definition.id, startedByUserId: o.user[who], now: NOW }));
    const { instanceId } = await start();
    const open = () => prisma.workflowTask.findMany({ where: { instanceId, status: { in: ["PENDING", "HELD"] } }, orderBy: { sequence: "asc" } });
    const act = async (actor: Who, decision: "COMPLETE" | "REJECT" | "RETURN" = "COMPLETE", comment?: string, now = NOW) =>
      engine.decideTask({ taskId: (await open())[0]!.id, organizationId: o.organizationId, actorUserId: o.user[actor], decision, comment, now });
    const status = async () => (await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).status;
    const instance = () => prisma.workflowInstance.findUniqueOrThrow({ where: { id: instanceId } });
    const told = async (who: Who) => prisma.notification.findMany({ where: { relatedId: request.id, recipients: { some: { userId: o.user[who] } } }, orderBy: { createdAt: "asc" } });
    return { o, request, definition, start, instanceId, open, act, status, instance, told };
  }
  const cover = (o: Awaited<ReturnType<typeof makeDbOrg>>, from: Who, to: Who, extra: object = {}) =>
    prisma.workflowDelegation.create({ data: { organizationId: o.organizationId, kind: "DELEGATION", fromUserId: o.user[from], toUserId: o.user[to], reference: `TAC-2026-${o.code}`, actions: ["APPROVE"], requestTypes: ["leave"], startsOn: day("2026-12-01"), endsOn: day("2026-12-31"), reason: "Vacation", createdByUserId: o.user.gm, ...extra } });

  it("runs two stages, moves the balance once and tells the employee at the end", async () => {
    const t = await begin([stage({ key: "a", action: "RECOMMEND" }), stage({ key: "b", selector: { kind: "RELATIONSHIP", contextCode: null, level: 2 } })]);
    expect((await t.start()).instanceId).toBe(t.instanceId);
    expect(await t.act("ao2")).toMatchObject({ ok: false });
    expect(await t.act("sup")).toMatchObject({ ok: true, outcome: null });
    expect(await t.o.balance("ao1")).toEqual({ reserved: 5, taken: 0, available: 15 });
    expect(await t.act("fin")).toMatchObject({ ok: true, outcome: "APPROVED", statement: "Approved by Femi Noel, Finance Manager." });
    expect(await t.status()).toBe("APPROVED");
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 5, available: 15 });
    expect((await t.told("ao1")).map((n) => n.title)).toEqual(["Leave approved"]);
    expect(await prisma.workflowDecision.count({ where: { instanceId: t.instanceId } })).toBe(2);
  });

  it("records an acknowledgement as received, not approved, and needs no one for a notify-only route", async () => {
    const t = await begin([stage({ key: "a", action: "ACKNOWLEDGE" })]);
    expect(await t.act("sup", "REJECT", "No")).toMatchObject({ ok: false });
    expect(await t.act("sup")).toMatchObject({ ok: true, outcome: "ACKNOWLEDGED" });
    expect(await t.status()).toBe("RECEIVED");
    const none = await begin([stage({ key: "n", action: "NOTIFY" })]);
    expect(await none.status()).toBe("RECEIVED");
    expect(await none.instance()).toMatchObject({ status: "COMPLETED", outcome: "NOTIFIED" });
  });

  it("rejects and returns with a reason, releasing the days", async () => {
    for (const [decision, status] of [["REJECT", "REJECTED"], ["RETURN", "RETURNED"]] as const) {
      const t = await begin([stage({ key: "a" }), stage({ key: "b", selector: { kind: "POSITION", positionId: "x" } })]);
      expect(await t.act("sup", decision)).toMatchObject({ ok: false, message: "Give a reason." });
      expect(await t.act("sup", decision, "Busy week")).toMatchObject({ ok: true });
      expect(await t.status()).toBe(status);
      expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 0, available: 20 });
      expect((await t.told("ao1"))[0]!.message).toContain("Busy week");
      expect(await t.open()).toHaveLength(0);
    }
  });

  it("counts two presses and two officers at once only once", async () => {
    const t = await begin([stage({ key: "a" })], "ao1", (o) => cover(o, "sup", "adm"));
    const taskId = (await t.open())[0]!.id;
    const go = (who: Who) => engine.decideTask({ taskId, organizationId: t.o.organizationId, actorUserId: t.o.user[who], decision: "COMPLETE", now: NOW });
    const results = await Promise.all([go("sup"), go("sup"), go("adm")]);
    expect(results.filter((r) => r.ok && r.outcome === "APPROVED")).toHaveLength(1);
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 5, available: 15 });
    expect(await prisma.workflowDecision.count({ where: { instanceId: t.instanceId } })).toBe(1);
  });

  it("signs for an absent officer in the substitute's own name", async () => {
    const t = await begin([stage({ key: "a" })], "ao2", async (o) => { await o.away("fin"); await cover(o, "fin", "adm"); });
    expect(await t.act("adm")).toMatchObject({ ok: true, statement: `Approved by Alicia Thompson, Administration Manager, on behalf of the Finance Manager under temporary signing authority TAC-2026-${t.o.code}.` });
    expect(await prisma.workflowDecision.findFirstOrThrow({ where: { instanceId: t.instanceId } })).toMatchObject({ actorUserId: t.o.user.adm, onBehalfOfUserId: t.o.user.fin, capacity: "TEMPORARY", substitutionReason: "Vacation" });
  });

  it("refuses cover that was revoked or ran out after the task arrived, then moves it on", async () => {
    const t = await begin([stage({ key: "a" })], "ao2", async (o) => { await o.away("fin"); await cover(o, "fin", "adm"); });
    await prisma.workflowDelegation.updateMany({ where: { organizationId: t.o.organizationId }, data: { revokedAt: NOW } });
    expect(await t.act("adm")).toMatchObject({ ok: false });
    expect(await engine.recheckWorkflow(t.instanceId, { now: NOW })).toBe(true);
    expect(await t.open()).toMatchObject([{ assigneeUserId: t.o.user.gm, capacity: "SUPERIOR" }]);
  });

  it("gives the request back when the officer returns, and leaves it alone otherwise", async () => {
    const t = await begin([stage({ key: "a" })], "ao2", (o) => o.away("fin"));
    expect((await t.open())[0]).toMatchObject({ assigneeUserId: t.o.user.gm });
    expect(await engine.recheckWorkflow(t.instanceId, { now: NOW })).toBe(false);
    expect(await engine.recheckWorkflow(t.instanceId, { now: new Date("2026-12-21T14:00:00Z") })).toBe(true);
    expect(await t.open()).toMatchObject([{ assigneeUserId: t.o.user.fin, capacity: "PRIMARY" }]);
  });

  it("holds and alerts when nobody can act, and lets an administrator assign", async () => {
    const t = await begin([stage({ key: "a" })], "ao2", async (o) => { await o.away("fin"); await o.away("gm"); });
    expect(await t.instance()).toMatchObject({ status: "HELD" });
    await outbox.deliverOutbox({ organizationId: t.o.organizationId, now: new Date() });
    expect((await t.told("adm"))[0]!.title).toContain("On hold");
    const taskId = (await t.open())[0]!.id;
    const hand = (by: Who, to: Who) => engine.assignByHand({ taskId, organizationId: t.o.organizationId, actorUserId: t.o.user[by], toUserId: t.o.user[to], reason: "Nobody else is here", now: NOW });
    expect(await hand("sup", "sup")).toMatchObject({ ok: false });
    expect(await hand("adm", "ao2")).toMatchObject({ ok: false });
    expect(await hand("adm", "adm")).toMatchObject({ ok: true });
    expect(await t.act("adm")).toMatchObject({ ok: true, outcome: "APPROVED" });
  });

  it("follows a transfer while waiting, and keeps finished decisions as they were", async () => {
    const t = await begin([stage({ key: "a", action: "RECOMMEND" }), stage({ key: "b", selector: { kind: "RELATIONSHIP", contextCode: null, level: 2 } })]);
    await t.act("sup");
    const before = await prisma.workflowDecision.findMany({ where: { instanceId: t.instanceId } });
    await prisma.position.update({ where: { id: t.o.seat.sup }, data: { reportsToPositionId: t.o.seat.adm } });
    expect(await engine.recheckWorkflow(t.instanceId, { reason: "Reporting line changed", now: NOW })).toBe(true);
    expect(await t.open()).toMatchObject([{ assigneeUserId: t.o.user.adm }]);
    expect(await prisma.workflowDecision.findMany({ where: { instanceId: t.instanceId } })).toEqual(before);
    await expect(prisma.workflowDecision.updateMany({ where: { instanceId: t.instanceId }, data: { comment: "changed" } })).rejects.toThrow();
  });

  it("keeps an approval when a message fails, retries it and sends it once", async () => {
    const t = await begin([stage({ key: "a" })]);
    await t.act("sup");
    const row = await prisma.governanceOutbox.findFirstOrThrow({ where: { organizationId: t.o.organizationId, topic: "EMPLOYEE_OUTCOME" } });
    await prisma.governanceOutbox.update({ where: { id: row.id }, data: { deliveredAt: null, attempts: 0, nextAttemptAt: NOW } });
    const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    expect(await outbox.deliverOutbox({ organizationId: t.o.organizationId, now: later(1), send: async () => { throw new Error("mail is down"); } })).toEqual({ delivered: 0, failed: 1 });
    expect(await t.status()).toBe("APPROVED");
    expect(await outbox.deliverOutbox({ organizationId: t.o.organizationId, now: later(2) })).toEqual({ delivered: 0, failed: 0 });
    expect(await outbox.deliverOutbox({ organizationId: t.o.organizationId, now: later(10) })).toEqual({ delivered: 1, failed: 0 });
    expect(await t.told("ao1")).toHaveLength(1);
  });

  it("keeps organisations apart and cancels cleanly", async () => {
    const t = await begin([stage({ key: "a" })]);
    const other = await makeDbOrg(prisma);
    const taskId = (await t.open())[0]!.id;
    expect(await engine.decideTask({ taskId, organizationId: other.organizationId, actorUserId: other.user.sup, decision: "COMPLETE", now: NOW })).toMatchObject({ ok: false });
    expect(await engine.decideTask({ taskId, organizationId: t.o.organizationId, actorUserId: other.user.sup, decision: "COMPLETE", now: NOW })).toMatchObject({ ok: false });
    await prisma.$transaction((tx) => engine.cancelWorkflow(tx, { subjectType: "LeaveRequest", subjectId: t.request.id, actorUserId: t.o.user.ao1, comment: "Plans changed", now: NOW }));
    expect(await t.instance()).toMatchObject({ status: "CANCELLED", outcome: "CANCELLED" });
    expect(await t.open()).toHaveLength(0);
  });
});
