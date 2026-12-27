/** Sending back, the employee's own stages, private notes and counted leave, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it } from "vitest";

import { stage } from "@/src/modules/governance/lib/fixture";
import type { Stage, StageAction } from "@/src/modules/governance/lib/model";
import { makeDbOrg, NOW, type Who } from "./db-fixture";

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("stage work (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let view: typeof import("@/src/modules/governance/data/my-tasks");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./engine");
    view = await import("@/src/modules/governance/data/my-tasks");
  });

  async function begin(stages: Stage[], prepare?: (o: Awaited<ReturnType<typeof makeDbOrg>>) => Promise<unknown>) {
    const o = await makeDbOrg(prisma);
    await prepare?.(o);
    const request = await o.leave("ao1");
    const definition = await o.publish(stages);
    const { instanceId } = await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: request.id, definitionId: definition.id, startedByUserId: o.user.ao1, now: NOW }));
    const open = () => prisma.workflowTask.findMany({ where: { instanceId, status: { in: ["PENDING", "HELD"] } }, orderBy: { sequence: "asc" } });
    const act = async (actor: Who, decision: "COMPLETE" | "REJECT" | "RETURN" | "SEND_BACK" = "COMPLETE", comment?: string, toStageKey?: string) =>
      engine.decideTask({ taskId: (await open())[0]!.id, organizationId: o.organizationId, actorUserId: o.user[actor], decision, comment, toStageKey, now: NOW });
    const seen = async (who: Who, manages = false) => (await view.getGovernedRequest({ userId: o.user[who], organizationId: o.organizationId, permissions: manages ? ["leave.manage"] : [] }, "LeaveRequest", request.id, manages))!;
    return { o, request, instanceId, open, act, seen, status: async () => (await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).status };
  }
  const femi: Stage["selector"] = { kind: "RELATIONSHIP", contextCode: null, level: 2 };

  it("goes back to an earlier stage, keeps what was signed, and asks for it again", async () => {
    const t = await begin([stage({ key: "a", name: "Supervisor", action: "RECOMMEND" }), stage({ key: "b", name: "Manager", selector: femi, sendBackTo: ["a"] })]);
    expect(await t.act("sup", "SEND_BACK", "Please", "a")).toMatchObject({ ok: false });
    expect(await t.act("sup")).toMatchObject({ ok: true });
    expect(await t.act("fin", "SEND_BACK", undefined, "a")).toMatchObject({ ok: false });
    expect(await t.act("fin", "SEND_BACK", "Check the cover", "nowhere")).toMatchObject({ ok: false });
    expect((await t.seen("fin")).act?.sendBackTo).toEqual([{ key: "a", name: "Supervisor" }]);
    expect(await t.act("fin", "SEND_BACK", "Check the cover", "a")).toMatchObject({ ok: true, outcome: null });
    expect(await t.status()).toBe("PENDING_APPROVAL");
    const [again] = await t.open();
    expect(again).toMatchObject({ stageKey: "a", assigneeUserId: t.o.user.sup });
    const shown = await t.seen("sup");
    expect(shown.stages.map((s) => s.status)).toEqual(["CURRENT", "WAITING"]);
    expect(shown.stages[0]!.statements).toHaveLength(1);
    expect(shown.history.some((h) => h.comment === "Check the cover")).toBe(true);
    // The first signature does not count for the second time through.
    expect(await t.act("fin")).toMatchObject({ ok: false });
    expect(await t.act("sup")).toMatchObject({ ok: true, outcome: null });
    expect(await t.act("fin")).toMatchObject({ ok: true, outcome: "APPROVED" });
    expect(await prisma.workflowDecision.count({ where: { instanceId: t.instanceId } })).toBe(4);
    expect(await t.o.balance("ao1")).toEqual({ reserved: 0, taken: 5, available: 15 });
  });

  it("lets the employee do their own stage and nothing more", async () => {
    const t = await begin([stage({ key: "me", name: "Your view", action: "RESPOND", selector: { kind: "SUBJECT" }, needsNote: true }), stage({ key: "b" })]);
    expect((await t.seen("ao1")).act).toMatchObject({ own: true, canReject: false, canReturn: false, needsNote: true });
    expect((await t.seen("adm", true)).stages[0]!.officers[0]).toMatchObject({ canReassign: false });
    expect(await t.act("sup", "COMPLETE", "For them")).toMatchObject({ ok: false });
    expect(await t.act("ao1", "RETURN", "Changed my mind")).toMatchObject({ ok: false });
    expect(await engine.assignByHand({ taskId: (await t.open())[0]!.id, organizationId: t.o.organizationId, toUserId: t.o.user.sup, actorUserId: t.o.user.adm, reason: "Quicker this way" })).toMatchObject({ ok: false });
    expect(await t.act("ao1")).toMatchObject({ ok: false });
    expect(await t.act("ao1", "COMPLETE", "I agree")).toMatchObject({ ok: true, outcome: null });
    // Now it is with the supervisor, so there is nothing for the employee to do.
    expect((await t.seen("ao1")).act).toBeNull();
    expect(await t.act("ao1")).toMatchObject({ ok: false });
    expect(await t.act("sup")).toMatchObject({ ok: true, outcome: "APPROVED" });
  });

  it("keeps private notes from the employee, but not the reason for a rejection", async () => {
    const stages = () => [stage({ key: "a", action: "REVIEW" as StageAction, privateNotes: true }), stage({ key: "b", selector: femi, privateNotes: true })];
    const t = await begin(stages());
    await t.act("sup", "COMPLETE", "Often late back");
    const text = async (who: Who, manages = false) => JSON.stringify(await t.seen(who, manages));
    expect(await text("ao1")).not.toContain("Often late back");
    expect(await text("ao2")).not.toContain("Often late back");
    for (const [who, manages] of [["sup", false], ["fin", false], ["adm", true]] as const) expect(await text(who, manages)).toContain("Often late back");
    await t.act("fin", "COMPLETE", "Fine this time");
    expect(await t.status()).toBe("APPROVED");
    expect(await text("ao1")).not.toContain("Fine this time");
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: t.request.id } })).finalDecisionComment).toBeNull();
    expect(JSON.stringify(await prisma.notification.findMany({ where: { relatedId: t.request.id, recipients: { some: { userId: t.o.user.ao1 } } } }))).not.toContain("Fine this time");
    const no = await begin(stages());
    await no.act("sup");
    await no.act("fin", "REJECT", "Year end closing");
    expect(JSON.stringify(await no.seen("ao1"))).toContain("Year end closing");
  });

  it("waits for a note or a document where the stage asks for one", async () => {
    const t = await begin([stage({ key: "a", needsDocument: true })]);
    expect(await t.act("sup")).toMatchObject({ ok: false });
    await prisma.leaveRequest.update({ where: { id: t.request.id }, data: { physicalDocumentReceivedAt: NOW } });
    expect(await t.act("sup")).toMatchObject({ ok: true, outcome: "APPROVED" });
  });

  it("tells others when a stage is done, without giving them a part", async () => {
    const o = await makeDbOrg(prisma);
    const request = await o.leave("ao1");
    const definition = await o.publish([stage({ key: "a", alsoTell: [{ kind: "USER", userId: o.user.gm }] })]);
    const { instanceId } = await prisma.$transaction((tx) => engine.startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: request.id, definitionId: definition.id, startedByUserId: o.user.ao1, now: NOW }));
    const [task] = await prisma.workflowTask.findMany({ where: { instanceId } });
    expect(await engine.decideTask({ taskId: task!.id, organizationId: o.organizationId, actorUserId: o.user.sup, decision: "COMPLETE", now: NOW })).toMatchObject({ ok: true });
    await (await import("./outbox")).deliverOutbox({ organizationId: o.organizationId });
    expect(await prisma.notification.count({ where: { relatedId: request.id, recipients: { some: { userId: o.user.gm } } } })).toBe(1);
    expect((await view.listGovernedTasks({ userId: o.user.gm, organizationId: o.organizationId, permissions: [] }, "mine", [request.id]))).toEqual([]);
  });

  it("counts leave already taken over the period the condition names", async () => {
    const more = (months?: number): Stage[] => [stage({ key: "a" }), stage({ key: "b", selector: femi, condition: { match: "ALL", tests: [{ field: "takenDays", op: "gt", value: 8, ...(months ? { months } : {}) }] } })];
    // Five earlier in the leave year and five now: more than eight.
    const taken = (o: Awaited<ReturnType<typeof makeDbOrg>>) => o.leave("ao1", { from: "2026-03-02", to: "2026-03-06", status: "APPROVED" });
    const needed = async (t: Awaited<ReturnType<typeof begin>>) => { const r = await t.act("sup"); expect(r).toMatchObject({ ok: true }); return (await t.open()).length === 1; };
    expect(await needed(await begin(more()))).toBe(false);
    expect(await needed(await begin(more(12), taken))).toBe(true);
    expect(await needed(await begin(more(3), taken))).toBe(false);
  });

  it("asks which leave type it is", async () => {
    const o = await makeDbOrg(prisma);
    const type = await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } });
    const { workflowSubject } = await import("./subjects");
    await import("./leave-subject");
    const request = await o.leave("ao1");
    const info = await prisma.$transaction((tx) => workflowSubject("LeaveRequest").load(tx, request.id));
    expect(info).toMatchObject({ requestType: `leave.type.${type.id}`, facts: { leaveType: type.id, leaveCategory: "VACATION" } });
  });
});
